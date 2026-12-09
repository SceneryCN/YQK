package com.yiqikan.viewer;

import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.net.Proxy;
import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okhttp3.dnsoverhttps.DnsOverHttps;

/** Keeps the address resolution override inside the room signaling client. */
public final class RoomDnsSockets {
    private static final Pattern ROOM_ROUTE =
        Pattern.compile("/rooms/[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}/viewer");

    private final WebView page;
    private final Map<String, WebSocket> sockets = new HashMap<>();
    private OkHttpClient client;
    private boolean destroyed;

    RoomDnsSockets(WebView page) {
        this.page = page;
    }

    @JavascriptInterface
    public void connect(String id, String address) {
        page.post(() -> {
            if (destroyed || sockets.containsKey(id)) return;
            try {
                URI uri = URI.create(address);
                if (!"wss".equals(uri.getScheme()) || uri.getHost() == null ||
                    uri.getRawUserInfo() != null || uri.getRawQuery() != null ||
                    uri.getRawFragment() != null || !ROOM_ROUTE.matcher(uri.getRawPath()).matches()) {
                    emit(id, "close", "");
                    return;
                }
                Request request = new Request.Builder().url(address).build();
                WebSocket socket = client().newWebSocket(request, new WebSocketListener() {
                    @Override
                    public void onOpen(WebSocket ws, Response response) {
                        notifyPage(id, ws, "open", "");
                    }

                    @Override
                    public void onMessage(WebSocket ws, String text) {
                        notifyPage(id, ws, "message", text);
                    }

                    @Override
                    public void onClosing(WebSocket ws, int code, String reason) {
                        ws.close(1000, null);
                        notifyPage(id, ws, "close", "");
                    }

                    @Override
                    public void onClosed(WebSocket ws, int code, String reason) {
                        notifyPage(id, ws, "close", "");
                    }

                    @Override
                    public void onFailure(WebSocket ws, Throwable error, Response response) {
                        notifyPage(id, ws, "close", "");
                    }
                });
                sockets.put(id, socket);
            } catch (RuntimeException error) {
                emit(id, "close", "");
            }
        });
    }

    @JavascriptInterface
    public void send(String id, String text) {
        page.post(() -> {
            WebSocket socket = sockets.get(id);
            if (socket != null) socket.send(text);
        });
    }

    @JavascriptInterface
    public void disconnect(String id) {
        page.post(() -> {
            WebSocket socket = sockets.remove(id);
            if (socket != null && !socket.close(1000, null)) socket.cancel();
        });
    }

    void destroy() {
        destroyed = true;
        sockets.values().forEach(WebSocket::cancel);
        sockets.clear();
        if (client != null) {
            client.dispatcher().cancelAll();
            client.connectionPool().evictAll();
        }
    }

    private OkHttpClient client() {
        if (client == null) {
            // Resolve the DNS provider normally. Only room-host lookups use DoH,
            // and HTTPS and WSS both retain ordinary certificate verification.
            OkHttpClient resolver = new OkHttpClient.Builder()
                .proxy(Proxy.NO_PROXY)
                .followRedirects(false)
                .callTimeout(4, TimeUnit.SECONDS)
                .build();
            DnsOverHttps dns = new DnsOverHttps.Builder()
                .client(resolver)
                .url(HttpUrl.get("https://cloudflare-dns.com/dns-query"))
                .build();
            client = new OkHttpClient.Builder()
                .dns(dns)
                .proxy(Proxy.NO_PROXY)
                .followRedirects(false)
                .connectTimeout(6, TimeUnit.SECONDS)
                .pingInterval(20, TimeUnit.SECONDS)
                .build();
        }
        return client;
    }

    private void notifyPage(String id, WebSocket socket, String event, String text) {
        page.post(() -> {
            if (sockets.get(id) != socket) return;
            if ("close".equals(event)) sockets.remove(id);
            emit(id, event, text);
        });
    }

    private void emit(String id, String event, String text) {
        if (!destroyed) {
            page.evaluateJavascript("globalThis.yiqikanNativeSocketEvent?.(" +
                JSONObject.quote(id) + "," + JSONObject.quote(event) + "," + JSONObject.quote(text) + ")", null);
        }
    }
}
