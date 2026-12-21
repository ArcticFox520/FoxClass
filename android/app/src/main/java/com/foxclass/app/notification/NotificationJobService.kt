package com.foxclass.app.notification

import android.app.job.JobParameters
import android.app.job.JobService

/** Persisted backup wake-up that survives process death/reboot where JobScheduler allows. */
class NotificationJobService : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            try {
                NotificationRuntime.get(applicationContext).reevaluate(manageService = true)
            } catch (_: Throwable) {
                // Degrade silently; alarms remain the primary inexact path.
            } finally {
                jobFinished(params, false)
            }
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = false
}
