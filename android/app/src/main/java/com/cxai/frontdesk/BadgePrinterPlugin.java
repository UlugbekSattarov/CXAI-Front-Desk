package com.cxai.frontdesk;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Prints visitor badges on a Brother QL label printer over Wi-Fi (port 9100). */
@CapacitorPlugin(name = "BadgePrinter")
public class BadgePrinterPlugin extends Plugin {
    private static final String PREFS = "badge_printer";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private JSObject settings() {
        JSObject o = new JSObject();
        o.put("host", prefs().getString("host", ""));
        o.put("twoColour", prefs().getBoolean("twoColour", true));
        return o;
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        call.resolve(settings());
    }

    @PluginMethod
    public void setSettings(PluginCall call) {
        String host = call.getString("host", "").trim();
        boolean two = Boolean.TRUE.equals(call.getBoolean("twoColour", true));
        prefs().edit().putString("host", host).putBoolean("twoColour", two).apply();
        call.resolve(settings());
    }

    @PluginMethod
    public void isReady(PluginCall call) {
        JSObject o = settings();
        o.put("ready", !prefs().getString("host", "").isEmpty());
        call.resolve(o);
    }

    @PluginMethod
    public void print(PluginCall call) {
        String image = call.getString("image", "");
        String host = prefs().getString("host", "");
        boolean two = prefs().getBoolean("twoColour", true);
        if (host.isEmpty()) { call.reject("No printer set up yet."); return; }
        if (image.isEmpty()) { call.reject("No badge to print."); return; }
        io.execute(() -> {
            try {
                String b64 = image.contains(",") ? image.substring(image.indexOf(',') + 1) : image;
                byte[] png = Base64.decode(b64, Base64.DEFAULT);
                Bitmap bmp = BitmapFactory.decodeByteArray(png, 0, png.length);
                if (bmp == null) throw new IllegalArgumentException("The badge picture couldn't be read.");
                byte[] job = BrotherRaster.build(bmp, two);
                bmp.recycle();
                try (Socket s = new Socket()) {
                    s.connect(new InetSocketAddress(host, 9100), 5000);
                    s.setSoTimeout(10000);
                    OutputStream os = s.getOutputStream();
                    os.write(job);
                    os.flush();
                    Thread.sleep(300);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't reach the printer at " + host + ": " + e.getMessage(), e);
            }
        });
    }

    /** Looks for printers on the Wi-Fi for a few seconds (Bonjour). */
    @PluginMethod
    public void discover(PluginCall call) {
        NsdManager nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        Map<String, JSObject> found = new LinkedHashMap<>();
        Handler main = new Handler(Looper.getMainLooper());
        NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onDiscoveryStopped(String t) {}
            @Override public void onStartDiscoveryFailed(String t, int e) {}
            @Override public void onStopDiscoveryFailed(String t, int e) {}
            @Override public void onServiceLost(NsdServiceInfo info) {}
            @Override public void onServiceFound(NsdServiceInfo info) {
                nsd.resolveService(info, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo i, int e) {}
                    @Override public void onServiceResolved(NsdServiceInfo i) {
                        if (i.getHost() == null) return;
                        String ip = i.getHost().getHostAddress();
                        JSObject o = new JSObject();
                        o.put("name", i.getServiceName());
                        o.put("host", ip);
                        synchronized (found) { found.put(ip, o); }
                    }
                });
            }
        };
        try {
            nsd.discoverServices("_pdl-datastream._tcp", NsdManager.PROTOCOL_DNS_SD, listener);
        } catch (Exception e) {
            call.reject("Couldn't search the network: " + e.getMessage());
            return;
        }
        main.postDelayed(() -> {
            try { nsd.stopServiceDiscovery(listener); } catch (Exception ignored) {}
            JSArray list = new JSArray();
            synchronized (found) { for (JSObject o : found.values()) list.put(o); }
            JSObject res = new JSObject();
            res.put("printers", list);
            call.resolve(res);
        }, 5000);
    }
}
