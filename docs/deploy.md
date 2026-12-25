# 멀리 있는 친구와 하기: Cloudflare에 올리기

무료 플랜으로 돼요. 올리기 전에 내 PC에서 해 보려면 `npm run dev`를 실행하고 `http://localhost:8787`을 열어요.

1. [Cloudflare](https://dash.cloudflare.com/sign-up)에서 계정을 만들어요.
2. `npx wrangler login`을 실행하고, 열린 브라우저에서 허용해요.
3. `npx wrangler secret put ROOM_KEY`를 실행하고, 물어보면 방장 암호를 붙여 넣어요. 새 Worker를 만들겠냐고 물으면 그러라고 해요. 암호는 16자 이상이어야 하고, 아래 명령으로 만들면 편해요.
4. `npm run deploy`를 실행하면 `https://partygamefriends.(내 주소).workers.dev`가 나와요. 방장 암호를 아직 안 넣었으면 배포가 멈춰요.

```powershell
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
```

방장 암호는 방을 만들 때 한 번 넣어요. 친구들은 초대 링크만 있으면 되니 알려 줄 필요가 없어요.

**비밀값은 코드에 적지 않아요.** 방장 암호는 Cloudflare 안에만 있고, 저장소와 설정 파일에는 이름만 있어요. GitHub에서 자동으로 배포하게 만든다면 Cloudflare API 토큰은 GitHub의 Settings > Secrets and variables > Actions에만 넣어요.

## 친구 초대

방장이 메뉴에서 친구 이름을 적으면 그 친구만의 링크가 나와요. 링크는 처음 입장한 기기에 묶이고, 다른 기기에서 열면 방장에게 물어봐요. 카카오톡 안에서 열었다가 크롬으로 옮겨도 다른 기기로 보이니, 그때는 허용해 주면 돼요. 방장은 메뉴의 **방장 링크 복사**로 다른 기기에 옮겨 갈 수 있어요. **방장 링크는 방장 권한 그 자체라서 다른 사람에게 보내면 안 돼요.**
