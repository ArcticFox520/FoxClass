package com.foxclass.app;

import android.os.Bundle;
import android.content.Intent;
import com.foxclass.app.bridge.FoxClassBridgePlugin;
import com.foxclass.app.bridge.SchoolSourcePlugin;
import com.foxclass.app.export.ExportSharePlugin;
import com.foxclass.app.keepalive.KeepAlivePlugin;
import com.foxclass.app.notification.NotificationNavigation;
import com.foxclass.app.notification.NotificationPlanPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FoxClassBridgePlugin.class);
        registerPlugin(SchoolSourcePlugin.class);
        registerPlugin(NotificationPlanPlugin.class);
        registerPlugin(KeepAlivePlugin.class);
        registerPlugin(ExportSharePlugin.class);
        super.onCreate(savedInstanceState);
        NotificationNavigation.INSTANCE.handleIntent(getIntent());
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        NotificationNavigation.INSTANCE.handleIntent(intent);
    }

    @Override
    public void onBackPressed() {
        if (getBridge() != null
                && getBridge().getWebView() != null
                && getBridge().getWebView().canGoBack()) {
            getBridge().getWebView().goBack();
            return;
        }
        super.onBackPressed();
    }
}
