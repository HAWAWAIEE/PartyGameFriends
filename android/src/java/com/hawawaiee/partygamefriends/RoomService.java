package com.hawawaiee.partygamefriends;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;

/** 방이 열려 있는 동안 폰이 앱과 와이파이를 재우지 않게 한다. 방장이 메신저를 잠깐 봐도 친구들이 끊기지 않는다. */
public final class RoomService extends Service {
  private WifiManager.WifiLock lock;
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int flags, int id) {
    getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("room", getString(R.string.room), NotificationManager.IMPORTANCE_LOW));
    PendingIntent back = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
    startForeground(1, new Notification.Builder(this, "room").setSmallIcon(R.drawable.ic_card).setContentTitle(getString(R.string.room)).setContentIntent(back).setOngoing(true).build());
    if (lock == null) { lock = ((WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "room"); lock.acquire(); }
    return START_NOT_STICKY;
  }
  @Override public void onTaskRemoved(Intent i) { stopSelf(); }
  @Override public void onDestroy() { if (lock != null && lock.isHeld()) lock.release(); super.onDestroy(); }
}
