package com.hawawaiee.partygamefriends;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** 게임 화면을 띄우고, 방을 만들면 이 폰을 서버로 연다. 방과 규칙은 화면(자바스크립트) 안에 있다. */
public final class MainActivity extends Activity {
  /** 앱 안에서만 쓰는 주소. 밖으로 나가지 않고 assets에서 꺼내 준다. 저장한 것이 여기에 묶이니 바꾸지 않는다 */
  private static final String HOME = "https://partygamefriends.invalid/";
  private static final int PORT = 4321;
  private WebView web;
  private volatile LanServer server;
  private volatile int port;

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    web = new WebView(this); web.setBackgroundColor(Color.rgb(0x2b, 0x0f, 0x19)); setContentView(web);
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setTextZoom(100);
    web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // 다른 앱을 잠깐 봐도 방이 계속 돈다
    if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true); // 시험용으로 만들었을 때만
    web.addJavascriptInterface(new Phone(), "PhoneServer");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        String url = r.getUrl().toString().split("[?#]")[0]; if (!url.startsWith(HOME)) return null;
        try { if (url.equals(HOME)) return new WebResourceResponse("text/html", "utf-8", getAssets().open("index.html")); } catch (IOException ignored) { }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
      }
      /** 게임 화면에는 다른 페이지를 띄우지 않는다. 앱의 서버를 만질 수 있는 곳이라서 */
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl(); if (u.toString().startsWith(HOME)) return false; if ("https".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (RuntimeException ignored) { } return true;
      }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { closeServer(); recreate(); return true; }
    });
    web.loadUrl(HOME);
  }
  /** 뒤로 가기는 게임을 끄지 않고 내려놓기만 한다 */
  @SuppressLint("MissingSuperCall") @Override public void onBackPressed() { moveTaskToBack(true); }
  @Override protected void onDestroy() { closeServer(); web.destroy(); super.onDestroy(); }

  private String page(String room) throws IOException {
    ByteArrayOutputStream all = new ByteArrayOutputStream(); try (InputStream in = getAssets().open("index.html")) { byte[] b = new byte[65536]; for (int n; (n = in.read(b)) > 0; ) all.write(b, 0, n); }
    String html = new String(all.toByteArray(), StandardCharsets.UTF_8); int at = html.indexOf("<head>") + 6; return html.substring(0, at) + "<meta name=\"friend-call\" content=\"#w" + room + "\">" + html.substring(at);
  }
  private void tell(String kind, int id, String text) { String js = "window.__phone&&__phone(" + JSONObject.quote(kind) + "," + id + "," + (text == null ? "null" : JSONObject.quote(text)) + ")"; runOnUiThread(() -> { if (server != null) web.evaluateJavascript(js, null); }); }
  private void closeServer() { LanServer s = server; server = null; if (s != null) s.stop(); stopService(new Intent(this, RoomService.class)); getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }

  /** 화면(자바스크립트)이 부르는 것. 앱 안의 게임 화면에서만 보인다 */
  private final class Phone {
    @JavascriptInterface public boolean open(String room) {
      if (!room.matches("[0-9a-f]{8}")) return false; LanServer old = server; server = null; if (old != null) old.stop();
      try {
        LanServer s = new LanServer(page(room), new LanServer.Events() {
          public void up(int id) { tell("up", id, null); } public void text(int id, String t) { tell("text", id, t); } public void down(int id) { tell("down", id, null); }
        });
        port = s.start(PORT); server = s;
      } catch (IOException e) { return false; }
      runOnUiThread(() -> { getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); try { startForegroundService(new Intent(MainActivity.this, RoomService.class)); } catch (RuntimeException ignored) { /* 없어도 화면을 켜 두면 된다 */ } });
      return true;
    }
    /** 친구가 찍을 주소들. 와이파이가 없으면 비어 있다 */
    @JavascriptInterface public String addresses() { JSONArray a = new JSONArray(); if (server != null) { List<String> all = LanServer.addresses(); for (String x : all) a.put("http://" + x + ":" + port); } return a.toString(); }
    @JavascriptInterface public void send(int id, String text, boolean fast) { LanServer s = server; if (s != null) s.send(id, text, fast); }
    @JavascriptInterface public void close(int id) { LanServer s = server; if (s != null) s.close(id); }
    @JavascriptInterface public void stop() { LanServer s = server; server = null; if (s != null) s.stop(); runOnUiThread(MainActivity.this::closeServer); }
    @JavascriptInterface public void share(String text) { runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))); }
  }
}
