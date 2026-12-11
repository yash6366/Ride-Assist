package com.rideassist.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyFactory
import java.security.KeyStore
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed AndroidKeyStore & asymmetric ECDSA P-256 verifier providing:
 * 1. AES-256-GCM encryption for JWT access/refresh tokens in private SharedPreferences.
 * 2. Asymmetric ECDSA P-256 (SHA256withECDSA) server entitlement lease verification using a pinned public key.
 * 3. Local AndroidKeyStore HMAC-SHA256 integrity binding for monotonic elapsedRealtime & bootCount.
 * Never embeds any private signing key in the Android application.
 */
object RideAssistSecureKeyManager {
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val VAULT_KEY_ALIAS = "rideassist_token_vault_aes_v1"
    private const val LEASE_HMAC_ALIAS = "rideassist_entitlement_hmac_v1"
    private const val VAULT_PREFS = "rideassist_encrypted_token_vault"
    private const val GCM_TAG_BITS = 128

    private fun decodeBase64(input: String): ByteArray {
        return try {
            Base64.decode(input.trim(), Base64.DEFAULT)
        } catch (_: Throwable) {
            // Pure-JVM fallback for local JUnit tests where android.util.Base64 is stubbed
            java.util.Base64.getDecoder().decode(input.trim())
        }
    }

    /**
     * Verifies a backend-signed ECDSA P-256 (ASN.1 DER Base64) entitlement lease signature
     * against a Base64-encoded SPKI X.509 public key. Fails closed on any error.
     */
    fun verifyServerLeaseSignature(
        canonicalPayload: String,
        signatureBase64: String,
        spkiPublicKeyBase64: String
    ): Boolean {
        if (canonicalPayload.isBlank() || signatureBase64.isBlank() || spkiPublicKeyBase64.isBlank()) {
            return false
        }
        return try {
            val keyBytes = decodeBase64(spkiPublicKeyBase64)
            val sigBytes = decodeBase64(signatureBase64)
            val publicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(keyBytes))
            val verifier = Signature.getInstance("SHA256withECDSA")
            verifier.initVerify(publicKey)
            verifier.update(canonicalPayload.toByteArray(Charsets.UTF_8))
            verifier.verify(sigBytes)
        } catch (_: Throwable) {
            false
        }
    }

    private fun getOrCreateAesKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(VAULT_KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val spec = KeyGenParameterSpec.Builder(
            VAULT_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()

        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE).apply {
            init(spec)
        }.generateKey()
    }

    private fun getOrCreateHmacKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(LEASE_HMAC_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val spec = KeyGenParameterSpec.Builder(
            LEASE_HMAC_ALIAS,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY
        )
            .setDigests(KeyProperties.DIGEST_SHA256)
            .build()

        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, ANDROID_KEYSTORE).apply {
            init(spec)
        }.generateKey()
    }

    fun signPayload(payload: String): String? {
        return try {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(getOrCreateHmacKey())
            val bytes = mac.doFinal(payload.toByteArray(Charsets.UTF_8))
            Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        }
    }

    fun verifyPayload(payload: String, expectedBase64: String): Boolean {
        if (expectedBase64.isBlank()) return false
        return try {
            val computed = signPayload(payload) ?: return false
            constantTimeEquals(computed, expectedBase64)
        } catch (_: Throwable) {
            false
        }
    }

    fun constantTimeEquals(a: String, b: String): Boolean {
        if (a.length != b.length) return false
        var diff = 0
        for (i in a.indices) {
            diff = diff or (a[i].code xor b[i].code)
        }
        return diff == 0
    }

    fun saveEncryptedValue(context: Context, key: String, plainValue: String): Boolean {
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateAesKey())
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(plainValue.toByteArray(Charsets.UTF_8))
            val combined = ByteArray(1 + iv.size + ciphertext.size)
            combined[0] = iv.size.toByte()
            System.arraycopy(iv, 0, combined, 1, iv.size)
            System.arraycopy(ciphertext, 0, combined, 1 + iv.size, ciphertext.size)
            val encoded = Base64.encodeToString(combined, Base64.NO_WRAP)
            context.getSharedPreferences(VAULT_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(key, encoded)
                .apply()
            true
        } catch (_: Exception) {
            false
        }
    }

    fun getDecryptedValue(context: Context, key: String): String? {
        return try {
            val encoded = context.getSharedPreferences(VAULT_PREFS, Context.MODE_PRIVATE)
                .getString(key, null) ?: return null
            val combined = Base64.decode(encoded, Base64.NO_WRAP)
            if (combined.size < 2) return null
            val ivLen = combined[0].toInt() and 0xFF
            if (combined.size <= 1 + ivLen) return null
            val iv = combined.copyOfRange(1, 1 + ivLen)
            val ciphertext = combined.copyOfRange(1 + ivLen, combined.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateAesKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun removeEncryptedValue(context: Context, key: String) {
        context.getSharedPreferences(VAULT_PREFS, Context.MODE_PRIVATE)
            .edit()
            .remove(key)
            .apply()
    }

    fun clearVault(context: Context) {
        context.getSharedPreferences(VAULT_PREFS, Context.MODE_PRIVATE)
            .edit()
            .clear()
            .apply()
    }
}
