package com.hawawaiee.partygamefriends;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.GZIPOutputStream;

/**
 * 와이파이 안에서만 쓰는 작은 서버. 게임 화면 하나를 내주고, 친구의 WebSocket을 받아 글을 그대로 전한다.
 * 게임은 모른다. 방은 앱 안의 화면(자바스크립트)이 돌린다. 안드로이드 없이도 돌아서 PC에서 시험한다.
 */
final class LanServer {
  interface Events { void up(int id); void text(int id, String text); void down(int id); }
  static final int MAX_CLIENTS = 24, MAX_TEXT = 256 * 1024, MAX_LINES = 100, FAST_BACKLOG = 64 * 1024, MAX_BACKLOG = 4 * 1024 * 1024;

  private final Events events;
  private final byte[] page, zipped;
  private final Map<Integer, Client> clients = new ConcurrentHashMap<>();
  private final AtomicInteger ids = new AtomicInteger(), open = new AtomicInteger();
  private final ExecutorService threads = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "lan"); t.setDaemon(true); return t; });
  private volatile ServerSocket server;

  LanServer(String html, Events events) throws IOException {
    this.events = events; page = html.getBytes(StandardCharsets.UTF_8);
    ByteArrayOutputStream z = new ByteArrayOutputStream(); try (GZIPOutputStream g = new GZIPOutputStream(z)) { g.write(page); } zipped = z.toByteArray();
  }

  /** 정해 둔 번호부터 비어 있는 곳에 연다. 번호가 그대로여야 친구가 새로고침해도 돌아온다 */
  int start(int port) throws IOException {
    IOException last = null;
    for (int p = port; p < port + 10; p++) try {
      ServerSocket s = new ServerSocket(); s.setReuseAddress(true); s.bind(new InetSocketAddress("0.0.0.0", p), 50); server = s; threads.execute(() -> accept(s)); return p;
    } catch (IOException e) { last = e; }
    throw last;
  }
  void stop() { ServerSocket s = server; server = null; if (s != null) try { s.close(); } catch (IOException ignored) { } for (Client c : clients.values()) c.end(); threads.shutdown(); }
  void send(int id, String text, boolean fast) { Client c = clients.get(id); if (c != null) c.send(text, fast); }
  void close(int id) { Client c = clients.get(id); if (c != null) c.end(); }

  private void accept(ServerSocket s) {
    while (server == s) try {
      Socket k = s.accept(); if (open.incrementAndGet() > MAX_CLIENTS * 4) { open.decrementAndGet(); k.close(); continue; }
      threads.execute(() -> { try { k.setSoTimeout(10_000); k.setTcpNoDelay(true); serve(k); } catch (Exception ignored) { } finally { open.decrementAndGet(); try { k.close(); } catch (IOException ignored) { } } });
    } catch (IOException | RejectedExecutionException e) { if (server != s) return; }
  }

  private static String line(InputStream in) throws IOException {
    StringBuilder b = new StringBuilder(); for (int c; (c = in.read()) >= 0; ) { if (c == '\n') return b.toString().trim(); if (b.length() > 8192) throw new IOException("long"); b.append((char) c); } throw new EOFException();
  }
  private void serve(Socket k) throws Exception {
    InputStream in = new BufferedInputStream(k.getInputStream()); OutputStream out = new BufferedOutputStream(k.getOutputStream(), 32 * 1024);
    String[] first = line(in).split(" "); Map<String, String> h = new HashMap<>(); int n = 0;
    for (String l; !(l = line(in)).isEmpty(); ) { if (++n > MAX_LINES) return; int at = l.indexOf(':'); if (at > 0) h.put(l.substring(0, at).trim().toLowerCase(Locale.ROOT), l.substring(at + 1).trim()); }
    String host = h.getOrDefault("host", ""), path = first.length > 1 ? first[1].split("\\?")[0] : "";
    // 다른 사이트가 이름을 속여 이 서버를 부르지 못하게, 숫자 주소로 온 것만 받는다
    if (!host.matches("[0-9.]+(:[0-9]+)?")) { answer(out, "403 Forbidden", "text/plain", new byte[0], false, false); return; }
    boolean head = first[0].equals("HEAD");
    if (path.equals("/play") && "websocket".equalsIgnoreCase(h.get("upgrade"))) { if (("http://" + host).equals(h.get("origin"))) talk(k, in, out, h.get("sec-websocket-key")); else answer(out, "403 Forbidden", "text/plain", new byte[0], false, false); }
    else if (!first[0].equals("GET") && !head) answer(out, "405 Method Not Allowed", "text/plain", new byte[0], false, false);
    else if (path.equals("/")) { boolean z = h.getOrDefault("accept-encoding", "").contains("gzip"); answer(out, "200 OK", "text/html; charset=utf-8", z ? zipped : page, z, head); }
    else answer(out, "404 Not Found", "text/plain", new byte[0], false, head);
  }
  private static void answer(OutputStream out, String status, String type, byte[] body, boolean zip, boolean head) throws IOException {
    out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length + (zip ? "\r\nContent-Encoding: gzip" : "") + "\r\nVary: Accept-Encoding\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
    if (!head) out.write(body); out.flush();
  }

  private void talk(Socket k, InputStream in, OutputStream out, String key) throws Exception {
    if (key == null || clients.size() >= MAX_CLIENTS) { answer(out, "503 Service Unavailable", "text/plain", new byte[0], false, false); return; }
    String ok = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
    out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + ok + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII)); out.flush();
    k.setSoTimeout(30_000); Client c = new Client(ids.incrementAndGet(), k, out); clients.put(c.id, c); threads.execute(c::write);
    try { events.up(c.id); c.read(new DataInputStream(in)); } finally { clients.remove(c.id); c.end(); events.down(c.id); }
  }

  private final class Client {
    final int id; private final Socket socket; private final OutputStream out; private final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<>(); private final AtomicInteger waiting = new AtomicInteger(); private volatile boolean over;
    Client(int id, Socket socket, OutputStream out) { this.id = id; this.socket = socket; this.out = out; }
    void send(String text, boolean fast) {
      if (over) return; int w = waiting.get(); if (fast && w > FAST_BACKLOG) return; if (w > MAX_BACKLOG) { end(); return; } push(1, text.getBytes(StandardCharsets.UTF_8));
    }
    private void push(int kind, byte[] b) {
      ByteArrayOutputStream f = new ByteArrayOutputStream(b.length + 10); f.write(0x80 | kind);
      if (b.length < 126) f.write(b.length); else if (b.length < 65536) { f.write(126); f.write(b.length >> 8); f.write(b.length); } else { f.write(127); for (int i = 7; i >= 0; i--) f.write(i > 3 ? 0 : b.length >> (8 * i)); }
      f.write(b, 0, b.length); byte[] all = f.toByteArray(); waiting.addAndGet(all.length); queue.add(all);
    }
    void write() {
      try { while (!over) { byte[] b = queue.take(); if (b.length == 0) return; out.write(b); if (queue.isEmpty()) out.flush(); waiting.addAndGet(-b.length); } } catch (IOException | InterruptedException e) { end(); }
    }
    void read(DataInputStream in) throws IOException {
      ByteArrayOutputStream text = new ByteArrayOutputStream(); boolean talking = false;
      while (!over) {
        int a = in.readUnsignedByte(), b = in.readUnsignedByte(), kind = a & 15; long size = b & 127; if ((b & 128) == 0 || (a & 0x70) != 0) return; // 브라우저는 늘 가려서 보낸다
        if (size == 126) size = in.readUnsignedShort(); else if (size == 127) size = in.readLong(); if (size < 0 || size + text.size() > MAX_TEXT) return;
        byte[] mask = new byte[4], body = new byte[(int) size]; in.readFully(mask); in.readFully(body); for (int i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
        if (kind == 8) { push(8, body.length >= 2 ? Arrays.copyOf(body, 2) : new byte[0]); try { Thread.sleep(50); } catch (InterruptedException ignored) { } return; }
        if (kind == 9) { push(10, body); continue; } if (kind == 10) continue;
        if (kind == 1 && !talking) talking = true; else if (kind != 0 || !talking) return;
        text.write(body, 0, body.length); if ((a & 0x80) != 0) { talking = false; String s = new String(text.toByteArray(), StandardCharsets.UTF_8); text.reset(); events.text(id, s); }
      }
    }
    void end() { if (over) return; over = true; queue.add(new byte[0]); threadsClose(); }
    private void threadsClose() { try { socket.close(); } catch (IOException ignored) { } }
  }

  /** 친구가 들어올 주소. 와이파이가 먼저고, 핫스팟을 켰으면 그것도 된다. 통신사 쪽과 VPN은 뺀다 */
  static List<String> addresses() {
    List<String> wifi = new ArrayList<>(), rest = new ArrayList<>();
    try {
      for (NetworkInterface i : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        String n = i.getName(); if (!i.isUp() || i.isLoopback() || i.isPointToPoint() || n.matches("(rmnet|ccmni|pdp|tun|tap|ppp|dummy|p2p|clat|v4-|wg|ipsec).*")) continue;
        for (InetAddress a : Collections.list(i.getInetAddresses())) if (a instanceof Inet4Address && !a.isLinkLocalAddress()) (n.startsWith("wlan") ? wifi : rest).add(a.getHostAddress());
      }
    } catch (SocketException ignored) { }
    wifi.addAll(rest); return wifi;
  }
}
