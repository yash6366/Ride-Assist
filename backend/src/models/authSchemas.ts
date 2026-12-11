import { z } from 'zod';

export const driverPinRegisterSchema = z.object({
  phoneNumber: z.string().min(10).max(24),
  pin: z.string().regex(/^\d{4}$/, 'PIN must be a 4-digit number.'),
  deviceLabel: z.string().max(120).optional(),
});

export const driverPinLoginSchema = z.object({
  phoneNumber: z.string().min(10).max(24),
  pin: z.string().regex(/^\d{4}$/, 'PIN must be a 4-digit number.'),
  deviceLabel: z.string().max(120).optional(),
});

export const guestLoginSchema = z.object({
  deviceId: z.string().trim().min(8, 'Valid device identifier is required.').max(128),
  deviceLabel: z.string().max(120).optional(),
});

export const driverChangePinSchema = z.object({
  currentPin: z.string().regex(/^\d{4}$/, 'Current PIN must be a 4-digit number.'),
  newPin: z.string().regex(/^\d{4}$/, 'New PIN must be a 4-digit number.'),
});

export const refreshSessionSchema = z.object({
  refreshToken: z.string().min(20).optional(),
});

export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z
    .string()
    .min(10, 'New password must be at least 10 characters.')
    .max(128),
});

export const logoutSchema = z.object({
  allDevices: z.boolean().optional().default(false),
});

export const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  deviceLabel: z.string().max(120).optional(),
});

export const driverProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  vehicleType: z.enum(['auto', 'bike', 'cab_mini', 'cab_sedan', 'cab_suv', 'ev', 'other']),
  vehicleNumber: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().optional().or(z.literal('')),
  preferredLanguage: z.string().trim().min(2).max(16).optional(),
  preferredPlatformSlugs: z.array(z.string().min(1).max(40)).max(10).optional(),
});

export const fcmTokenSchema = z.object({
  fcmToken: z.string().min(10).max(512),
});

export type DriverPinRegisterInput = z.infer<typeof driverPinRegisterSchema>;
export type DriverPinLoginInput = z.infer<typeof driverPinLoginSchema>;
export type GuestLoginInput = z.infer<typeof guestLoginSchema>;
export type DriverChangePinInput = z.infer<typeof driverChangePinSchema>;
export type RefreshSessionInput = z.infer<typeof refreshSessionSchema>;
export type AdminChangePasswordInput = z.infer<typeof adminChangePasswordSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
export type DriverProfileInput = z.infer<typeof driverProfileSchema>;
export type FcmTokenInput = z.infer<typeof fcmTokenSchema>;
