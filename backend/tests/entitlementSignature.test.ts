/**
 * Entitlement signature contract between the backend (signer) and the Android app (verifier).
 *
 * The ONLY client that verifies entitlements is the Android app (RideAssistConfigStore /
 * RideAssistSecureKeyManager, SHA256withECDSA over a DER SPKI P-256 key). The website and admin
 * dashboard never verify entitlements and must not receive any entitlement key.
 *
 * CROSS_PLATFORM_VECTOR was produced by signEntitlementLease() with a throwaway P-256 key whose
 * private half was discarded. The identical vector is asserted in
 * android/app/src/test/java/com/rideassist/app/RideAssistNativeTests.kt, so a change to the canonical
 * format or signature encoding on either side breaks a test.
 */
import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalLeasePayload,
  getEntitlementPublicKeySpkiBase64,
  signEntitlementLease,
  verifySignedEntitlementLease,
  type SignedEntitlementLease,
} from '../src/services/subscriptionService';

const CROSS_PLATFORM_VECTOR = {
  publicKeySpkiBase64:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEnILq4buMGOWoXjVc67kL8hsQ0JTtwJEiiJfS2JS+ukAX+jYWVuDriEqBPj5JUrWX/ndf6mcdSfRsTGRMNYiIpg==',
  canonical:
    'v2|7f3c2a10-5b9e-4c1d-8e2f-0a1b2c3d4e5f|11111111-2222-4333-8444-555555555555|99999999-8888-4777-8666-555555555555|monthly_199|active|1|1796990000000|1796990000000|1799582000000|2592000|1800',
  signature:
    'MEQCIDe3wHqDM2u5WnP9xvKcLxwEON7zr6nNeQoQozrJnTlmAiA+my1v3pDpTCo6YUW7suAcvBZoVLmUpe0kbfjYItwOZA==',
  lease: {
    version: 2 as const,
    algorithm: 'ES256' as const,
    leaseId: '7f3c2a10-5b9e-4c1d-8e2f-0a1b2c3d4e5f',
    userId: '11111111-2222-4333-8444-555555555555',
    subscriptionId: '99999999-8888-4777-8666-555555555555',
    planCode: 'monthly_199',
    status: 'active' as const,
    hasAccess: true,
    issuedAtMs: 1796990000000,
    serverNowMs: 1796990000000,
    expiresAtMs: 1799582000000,
    remainingSeconds: 2592000,
    maxOfflineGraceSeconds: 1800,
  },
};

function freshLease(overrides: Partial<Omit<SignedEntitlementLease, 'signature'>> = {}) {
  const now = Date.now();
  return signEntitlementLease({
    version: 2,
    algorithm: 'ES256',
    leaseId: crypto.randomUUID(),
    userId: 'driver-1',
    subscriptionId: crypto.randomUUID(),
    planCode: 'yearly_1999',
    status: 'active',
    hasAccess: true,
    issuedAtMs: now,
    serverNowMs: now,
    expiresAtMs: now + 365 * 24 * 3600 * 1000,
    remainingSeconds: 365 * 24 * 3600,
    maxOfflineGraceSeconds: 1800,
    ...overrides,
  });
}

describe('Entitlement signatures (backend signer ↔ Android verifier)', () => {
  describe('cross-platform vector (same bytes asserted in the Android unit tests)', () => {
    it('canonical string format is unchanged', () => {
      expect(canonicalLeasePayload(CROSS_PLATFORM_VECTOR.lease)).toBe(CROSS_PLATFORM_VECTOR.canonical);
    });

    it('backend-issued signature verifies with the DER SPKI public key Android pins', () => {
      const result = verifySignedEntitlementLease(
        { ...CROSS_PLATFORM_VECTOR.lease, signature: CROSS_PLATFORM_VECTOR.signature },
        0,
        CROSS_PLATFORM_VECTOR.lease.userId,
        CROSS_PLATFORM_VECTOR.publicKeySpkiBase64
      );
      // The vector's own validity window is fixed; only the signature verdict matters here
      expect(result.reason).not.toBe('INVALID_LEASE_SIGNATURE');
      expect(result.valid).toBe(true);
    });
  });

  describe('algorithm and encoding', () => {
    it('signs with ECDSA P-256 / SHA-256 and DER-encoded signatures (what SHA256withECDSA expects)', () => {
      const lease = freshLease();
      const sig = Buffer.from(lease.signature, 'base64');
      expect(sig[0]).toBe(0x30); // ASN.1 SEQUENCE, i.e. DER, not raw r||s (IEEE P1363)
      expect(lease.algorithm).toBe('ES256');
      const pub = crypto.createPublicKey({
        key: Buffer.from(getEntitlementPublicKeySpkiBase64(), 'base64'),
        format: 'der',
        type: 'spki',
      });
      expect(pub.asymmetricKeyType).toBe('ec');
      expect(pub.asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
    });

    it('publishes only the public key: the SPKI export contains no private material', () => {
      const spki = Buffer.from(getEntitlementPublicKeySpkiBase64(), 'base64');
      expect(spki.length).toBe(91); // P-256 SubjectPublicKeyInfo
      expect(() => crypto.createPrivateKey({ key: spki, format: 'der', type: 'pkcs8' })).toThrow();
    });
  });

  describe('verification outcomes', () => {
    it('accepts a valid lease', () => {
      const result = verifySignedEntitlementLease(freshLease(), 0, 'driver-1');
      expect(result).toMatchObject({ valid: true, reason: 'OK' });
    });

    it('rejects a lease signed with a different key', () => {
      const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const forged = signEntitlementLease(
        (({ signature: _s, ...rest }) => rest)(freshLease()),
        other.privateKey
      );
      expect(verifySignedEntitlementLease(forged, 0, 'driver-1').reason).toBe('INVALID_LEASE_SIGNATURE');
    });

    it('rejects a corrupted signature', () => {
      const lease = freshLease();
      const bytes = Buffer.from(lease.signature, 'base64');
      bytes[bytes.length - 1] ^= 0x01;
      const result = verifySignedEntitlementLease({ ...lease, signature: bytes.toString('base64') }, 0, 'driver-1');
      expect(result.reason).toBe('INVALID_LEASE_SIGNATURE');
    });

    it.each([
      ['planCode', { planCode: 'monthly_199' }],
      ['status', { status: 'trial' as const }],
      ['remainingSeconds', { remainingSeconds: 400 * 24 * 3600 }],
      ['expiresAtMs', { expiresAtMs: Date.now() + 999 * 24 * 3600 * 1000 }],
      ['maxOfflineGraceSeconds', { maxOfflineGraceSeconds: 7200 }],
      ['subscriptionId', { subscriptionId: null }],
      ['leaseId', { leaseId: 'replayed-lease' }],
    ])('rejects a payload with a modified %s', (_field, change) => {
      const lease = freshLease();
      const result = verifySignedEntitlementLease({ ...lease, ...change }, 0, 'driver-1');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('INVALID_LEASE_SIGNATURE');
    });

    it('rejects a lease whose hasAccess flag was flipped', () => {
      const lease = freshLease({ hasAccess: false, status: 'expired', remainingSeconds: 0, expiresAtMs: 0 });
      const result = verifySignedEntitlementLease({ ...lease, hasAccess: true, status: 'active' }, 0, 'driver-1');
      expect(result.reason).toBe('INVALID_LEASE_SIGNATURE');
    });

    it('rejects a lease issued to another account', () => {
      expect(verifySignedEntitlementLease(freshLease(), 0, 'driver-2').reason).toBe('ACCOUNT_MISMATCH');
    });

    it('rejects a correctly signed but expired entitlement', () => {
      const past = Date.now() - 2 * 24 * 3600 * 1000;
      const lease = freshLease({ serverNowMs: Date.now(), expiresAtMs: past, remainingSeconds: 0 });
      expect(verifySignedEntitlementLease(lease, 0, 'driver-1').reason).toBe('LEASE_EXPIRED');
    });

    it('rejects a correctly signed lease once its remaining time has elapsed offline', () => {
      const lease = freshLease({ remainingSeconds: 60, maxOfflineGraceSeconds: 1800 });
      expect(verifySignedEntitlementLease(lease, 61_000, 'driver-1').reason).toBe('LEASE_EXPIRED');
    });

    it('rejects a lease used beyond the offline grace window', () => {
      const lease = freshLease();
      expect(verifySignedEntitlementLease(lease, 1801_000, 'driver-1').reason).toBe('OFFLINE_GRACE_EXCEEDED');
    });

    it('rejects a correctly signed "no access" lease (activation is not implied)', () => {
      const lease = freshLease({ hasAccess: false, status: 'expired', remainingSeconds: 0, expiresAtMs: 0 });
      expect(verifySignedEntitlementLease(lease, 0, 'driver-1').reason).toBe('NO_ACTIVE_ENTITLEMENT');
    });

    it('rejects an unexpected algorithm label', () => {
      const lease = freshLease();
      const result = verifySignedEntitlementLease({ ...lease, algorithm: 'HS256' as never }, 0, 'driver-1');
      expect(result.reason).toBe('MALFORMED_LEASE');
    });
  });
});
