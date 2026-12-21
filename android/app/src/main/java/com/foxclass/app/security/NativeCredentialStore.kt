package com.foxclass.app.security

/**
 * Native-only credential/session persistence namespaced by data source id.
 *
 * Values are stored through [SecretStore] (Android Keystore backed in production).
 * Password and session values must never be returned to JavaScript or written to logs.
 */
class NativeCredentialStore(private val storage: SecretStore) {
    fun saveCredential(sourceId: String, username: String?, password: String?, loginMethod: String) {
        validateSourceId(sourceId)
        require(loginMethod.isNotBlank()) { "loginMethod must not be blank" }
        putOrRemove(usernameKey(sourceId), username)
        putOrRemove(passwordKey(sourceId), password)
        storage.putString(methodKey(sourceId), loginMethod)
    }

    fun readCredential(sourceId: String): StoredCredential? {
        validateSourceId(sourceId)
        val username = storage.getString(usernameKey(sourceId))
        val password = storage.getString(passwordKey(sourceId))
        val method = storage.getString(methodKey(sourceId))
        if (username == null && password == null && method == null) return null
        return StoredCredential(
            sourceId = sourceId,
            loginMethod = method ?: "password",
            username = username,
            password = password,
        )
    }

    fun hasStoredPassword(sourceId: String): Boolean {
        validateSourceId(sourceId)
        return !storage.getString(passwordKey(sourceId)).isNullOrEmpty()
    }

    fun clearCredential(sourceId: String) {
        validateSourceId(sourceId)
        storage.remove(usernameKey(sourceId))
        storage.remove(passwordKey(sourceId))
        storage.remove(methodKey(sourceId))
    }

    fun saveSession(sourceId: String, value: String) {
        validateSourceId(sourceId)
        if (value.isEmpty()) {
            storage.remove(sessionKey(sourceId))
        } else {
            storage.putString(sessionKey(sourceId), value)
        }
    }

    fun readSession(sourceId: String): String? {
        validateSourceId(sourceId)
        return storage.getString(sessionKey(sourceId))
    }

    fun clearSession(sourceId: String) {
        validateSourceId(sourceId)
        storage.remove(sessionKey(sourceId))
    }

    private fun putOrRemove(key: String, value: String?) {
        if (value == null) storage.remove(key) else storage.putString(key, value)
    }

    private fun validateSourceId(sourceId: String) {
        require(SOURCE_ID_PATTERN.matches(sourceId)) {
            "sourceId must be a safe key segment"
        }
    }

    private fun usernameKey(sourceId: String) = "credential.$sourceId.v1.username"
    private fun passwordKey(sourceId: String) = "credential.$sourceId.v1.password"
    private fun methodKey(sourceId: String) = "credential.$sourceId.v1.method"
    private fun sessionKey(sourceId: String) = "session.$sourceId.v1"

    private companion object {
        val SOURCE_ID_PATTERN = Regex("[A-Za-z0-9_-]+")
    }
}
