# PartyGameFriends

친구들과 폰으로 하는 게임 모음이에요. 같은 와이파이에서 함께 하거나 혼자 AI와 할 수 있고, 빈자리는 AI가 채워요.

- **포커:** 텍사스 홀덤, 파이브 카드 드로우
- **원카드**
- **도둑잡기**
- **꼬리잡기:** 서로 방해하는 실시간 게임

## 시작하기

[Releases](https://github.com/HAWAWAIEE/PartyGameFriends/releases/latest)에서 `PartyGameFriends.html`을 받아 크롬으로 열어요. 아이폰은 [한 번 준비](docs/iphone.md)가 필요해요.

## 같은 와이파이에서 함께 하기

방장만 안드로이드 앱을 깔아요. 친구는 아무것도 안 깔아도 돼요.

1. 방장이 앱에서 **멀티플레이 > 가까이 있는 친구들과 플레이 > 방 만들기**를 눌러요.
2. 친구가 폰 카메라로 QR을 찍으면 들어와요.

앱 없이 파일로 연 방은 방장과 친구가 서로의 QR을 찍어야 이어져요.

## 개발

Node.js 22.18 이상이 필요해요.

```powershell
npm install
npm run build   # dist/PartyGameFriends.html
npm run check   # 타입 검사
npm test        # 시험
npm run app     # 방장용 앱. 안드로이드 SDK가 있어야 해요
```

- [DESIGN.md](DESIGN.md): 구조와 새 게임을 더하는 방법
- [docs/deploy.md](docs/deploy.md): 멀리 있는 친구와 하려고 서버에 올리는 방법

## 라이선스

Copyright (C) 2026 HAWAWAIEE

[GNU Affero General Public License v3.0](LICENSE)
