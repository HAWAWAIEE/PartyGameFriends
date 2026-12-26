package com.hawawaiee.partygamefriends;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Base64;

/** 앱의 서버를 PC에서 그대로 돌린다. 앱의 화면 대신 표준 입출력으로 말한다. */
final class LanHarness {
  public static void main(String[] a) throws Exception {
    PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8"); LanServer[] s = { null };
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    for (String l; (l = in.readLine()) != null; ) {
      String[] p = l.split("\t");
      switch (p[0]) {
        case "open": {
          String html = new String(Files.readAllBytes(Paths.get(a[0])), StandardCharsets.UTF_8).replaceFirst("<head>", "<head><meta name=\"friend-call\" content=\"#w" + p[1] + "\">");
          s[0] = new LanServer(html, new LanServer.Events() {
            void say(String x) { synchronized (out) { out.println(x); } }
            public void up(int id) { say("up\t" + id); } public void down(int id) { say("down\t" + id); }
            public void text(int id, String t) { say("text\t" + id + "\t" + Base64.getEncoder().encodeToString(t.getBytes(StandardCharsets.UTF_8))); }
          });
          out.println("port\t" + s[0].start(Integer.parseInt(p[2])) + "\t" + String.join(",", LanServer.addresses())); break;
        }
        case "send": if (s[0] != null) s[0].send(Integer.parseInt(p[1]), new String(Base64.getDecoder().decode(p[3]), StandardCharsets.UTF_8), p[2].equals("1")); break;
        case "close": if (s[0] != null) s[0].close(Integer.parseInt(p[1])); break;
        case "stop": if (s[0] != null) s[0].stop(); s[0] = null; break;
      }
    }
    System.exit(0);
  }
}
