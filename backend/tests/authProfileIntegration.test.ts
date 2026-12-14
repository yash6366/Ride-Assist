import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { initializeRateLimitStore } from '../src/middleware/rateLimit';

describe('Driver Profile Editing & Subscription Boundary', () => {
  const app = createApp();

  beforeAll(async () => {
    await initializeRateLimitStore();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  it('allows updating profile name/city when trial is expired if preferred platforms are unchanged, but blocks changing platforms', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      phoneNumber: '9876543210',
      pin: '4826',
      deviceLabel: 'Test Device',
    });
    expect(reg.status).toBe(200);
    const token = reg.body.data.accessToken as string;
    const userId = reg.body.data.user.id as string;

    // Initial profile setup
    const setupRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Ramesh Kumar',
        city: 'Bengaluru',
        vehicleType: 'auto',
        vehicleNumber: 'KA01AB1234',
        preferredPlatformSlugs: ['uber', 'rapido'],
      });
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.data.profileCompleted).toBe(true);

    // Expire the user's trial in DB (respecting expires_at > starts_at constraint)
    await query(
      `UPDATE user_subscriptions SET starts_at = NOW() - INTERVAL '25 hours', expires_at = NOW() - INTERVAL '1 hour', status = 'expired' WHERE user_id = $1`,
      [userId],
      { role: 'system_auth' }
    );

    // Editing name/city with unchanged preferredPlatformSlugs should succeed
    const editRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Ramesh K',
        city: 'Mysuru',
        vehicleType: 'auto',
        vehicleNumber: 'KA01AB1234',
        preferredPlatformSlugs: ['uber', 'rapido'],
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.profile.fullName).toBe('Ramesh K');
    expect(editRes.body.data.profile.city).toBe('Mysuru');

    // Changing preferredPlatformSlugs while expired must still be rejected with 403 SUBSCRIPTION_REQUIRED
    const changePlatformRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Ramesh K',
        city: 'Mysuru',
        vehicleType: 'auto',
        preferredPlatformSlugs: ['uber', 'ola'],
      });
    expect(changePlatformRes.status).toBe(403);
    expect(changePlatformRes.body.error.code).toBe('SUBSCRIPTION_REQUIRED');
  });
});
