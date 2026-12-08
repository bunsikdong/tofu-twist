# 두부의 나선 타워 · TOFU TWIST

별을 모으고 빨간 장애물을 피해서 일곱 층 아래의 도착 발판까지 내려가세요.

## 실행과 조작
- Hi3D에서 `hi3d-index.html`을 엽니다. ZIP으로 실행하려면 압축을 푼 `tofu-twist` 폴더를 로컬 HTTP 서버로 제공하세요. 예: Python이 설치된 Windows에서 `py -m http.server 8765`를 실행한 뒤 `http://localhost:8765/hi3d-index.html`에 접속합니다. 실행 중 외부 리소스는 필요하지 않습니다.
- 방향키 또는 `A`/`D`, 마우스 드래그로 타워를 돌립니다. `Esc`는 일시정지 및 재개입니다. 별 하나는 10점이며, 도전 중인 층과 점수는 같은 브라우저에서 이어할 수 있습니다.
- 배경음악은 첫 조작 후 재생됩니다. 오른쪽 위 `BGM`으로 음악만 켜거나 끄고, 이 설정은 브라우저에 저장됩니다. 착지, 별 획득, 실패, 클리어에는 별도 효과음이 납니다.

## 구성
- `assets/hi3d-tofu.glb`의 `Idle_Bounce_1s`, `Landing_Squash_1s`를 그대로 사용합니다. 착지에 추가된 화면 변형과 입자는 바닥 판정이나 반동에 영향을 주지 않습니다.
- `hi3d-rules.mjs`는 기존 발판, 회전, 충돌 규칙입니다. `hi3d-audio.mjs`는 음원 파일 없이 브라우저에서 소리를 합성합니다.
- 모델은 `assets/`, Three.js와 GLTFLoader는 `vendor/`에 포함되어 있습니다.
