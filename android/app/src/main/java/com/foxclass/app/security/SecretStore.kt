package com.foxclass.app.security

interface SecretStore {
    fun getString(key: String): String?
    fun putString(key: String, value: String)
    fun remove(key: String)
    fun clear()
}

data class StoredCredential(
    val sourceId: String,
    val loginMethod: String,
    val username: String?,
    val password: String?,
)
