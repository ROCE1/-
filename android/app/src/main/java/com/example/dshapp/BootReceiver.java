package com.example.dshapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/**
 * 开机 / App 升级后把闹钟重新注册回去，并把常驻通知挂回来。
 *
 * Android 重启会清空 AlarmManager；升级 APK 会杀掉进程 —— 两种情况常驻通知都会消失，
 * 0.10.0 起监听 MY_PACKAGE_REPLACED，升级完不打开 App 也会自己挂回来。
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action);
        boolean replaced = Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
        if (!boot && !replaced) return;

        // 只有重启才需要重注册闹钟；升级后 AlarmManager 里的闹钟还在
        if (boot) {
            long now = System.currentTimeMillis();
            for (JSONObject record : ReminderStore.alarms(context)) {
                if (record.optLong("at") <= now) continue;
                Alarms.schedule(context, record);
            }
        }

        // 用户在设置里关了横幅就不挂
        if (!ReminderStore.isBannerVisible(context)) return;

        // 顺带把常驻通知挂回去（进度沿用上次存下来的）
        TaskForegroundService.update(
                context,
                ReminderStore.panelTitle(context),
                ReminderStore.panelText(context),
                ReminderStore.progressDone(context),
                ReminderStore.progressTotal(context));
    }
}
