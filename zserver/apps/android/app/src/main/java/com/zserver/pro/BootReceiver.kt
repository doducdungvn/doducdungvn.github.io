package com.zserver.pro

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            val prefs = context.getSharedPreferences("zserver_prefs", Context.MODE_PRIVATE)
            if (prefs.getBoolean("autostart", false)) {
                ContextCompat.startForegroundService(
                    context,
                    Intent(context, ServerForegroundService::class.java)
                )
            }
        }
    }
}
