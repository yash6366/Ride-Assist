import { env } from '../config/env';
import { getSupabaseAdminClient } from '../config/supabase';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export interface OtpDispatchResult {
  provider: string;
  dispatched: boolean;
  devOtp?: string;
}

export async function dispatchOtpCode(phoneNumber: string, otpCode: string): Promise<OtpDispatchResult> {
  if (env.OTP_MODE === 'dev') {
    logger.info('OTP generated in dev/test mode', { phoneEnding: phoneNumber.slice(-4) });
    return {
      provider: 'dev',
      dispatched: true,
      ...(env.NODE_ENV === 'development' || env.NODE_ENV === 'test' ? { devOtp: otpCode } : {}),
    };
  }

  if (env.OTP_MODE === 'supabase') {
    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      throw new AppError('Supabase OTP provider is not configured.', 500, 'OTP_PROVIDER_UNCONFIGURED');
    }
    const { error } = await supabase.auth.signInWithOtp({ phone: phoneNumber });
    if (error) {
      logger.error('Supabase OTP dispatch failed', { message: error.message });
      throw new AppError('Failed to send verification code via SMS.', 502, 'OTP_DISPATCH_FAILED');
    }
    return { provider: 'supabase', dispatched: true };
  }

  if (env.OTP_MODE === 'msg91') {
    if (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID) {
      throw new AppError('MSG91 SMS credentials are not configured.', 500, 'OTP_PROVIDER_UNCONFIGURED');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const mobile = phoneNumber.replace(/^\+/, '');
      const res = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          authkey: env.MSG91_AUTH_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: env.MSG91_TEMPLATE_ID,
          mobile,
          otp: otpCode,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new AppError('MSG91 rejected the OTP delivery request.', 502, 'OTP_DISPATCH_FAILED');
      }
      return { provider: 'msg91', dispatched: true };
    } finally {
      clearTimeout(timer);
    }
  }

  if (env.OTP_MODE === 'twilio') {
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM_NUMBER) {
      throw new AppError('Twilio SMS credentials are not configured.', 500, 'OTP_PROVIDER_UNCONFIGURED');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const form = new URLSearchParams({
        To: phoneNumber,
        From: env.TWILIO_FROM_NUMBER,
        Body: `Your RideAssist verification code is ${otpCode}. Valid for 5 minutes.`,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        throw new AppError('Twilio rejected the OTP SMS request.', 502, 'OTP_DISPATCH_FAILED');
      }
      return { provider: 'twilio', dispatched: true };
    } finally {
      clearTimeout(timer);
    }
  }

  if (env.OTP_MODE === 'sms_webhook') {
    if (!env.SMS_WEBHOOK_URL) {
      throw new AppError('SMS webhook URL is not configured.', 500, 'OTP_PROVIDER_UNCONFIGURED');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.SMS_WEBHOOK_API_KEY ? { 'x-api-key': env.SMS_WEBHOOK_API_KEY } : {}),
        },
        body: JSON.stringify({
          phoneNumber,
          otpCode,
          message: `Your RideAssist verification code is ${otpCode}. Valid for 5 minutes.`,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new AppError('SMS webhook failed to deliver OTP.', 502, 'OTP_DISPATCH_FAILED');
      }
      return { provider: 'sms_webhook', dispatched: true };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError('Unsupported OTP provider configuration.', 500, 'OTP_PROVIDER_UNCONFIGURED');
}
