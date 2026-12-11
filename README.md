# 파일 병합

PDF와 TXT를 정렬해 하나의 PDF로 내려받는 한국어 웹사이트입니다. 파일 읽기, 잠금 해제, 정렬, 제목 추출, 병합은 브라우저에서 처리합니다.

## 내 컴퓨터에서 실행하기

1. [Node.js 22 LTS](https://nodejs.org/en/download) 최신 패치 버전을 설치합니다. 설치 뒤 터미널을 다시 엽니다.
2. 프로젝트 폴더를 엽니다. Windows에서는 폴더를 마우스 오른쪽 버튼으로 클릭한 뒤 **터미널에서 열기**를 선택합니다.
3. 아래 명령을 한 줄씩 실행합니다. PowerShell에서 실행 정책 오류가 뜨면 `npm` 대신 `npm.cmd`를 입력하세요.

   ```sh
   npm install
   npm run dev
   ```

4. 터미널에 표시된 **Local** 주소를 브라우저에서 엽니다. 종료하려면 터미널에서 **Ctrl+C**를 누릅니다.

배포용 파일을 직접 확인하려면 `npm run build`로 `dist` 폴더를 만든 다음 `npm run preview`를 실행합니다.

## GitHub에 처음 올리기

1. GitHub에서 `ch-asahi` 계정으로 로그인한 뒤 [새 저장소 만들기](https://github.com/new)를 엽니다.
2. **Owner**를 `ch-asahi`, **Repository name**을 `pdf-merger`, 공개 범위를 **Public**으로 선택합니다. README, .gitignore, 라이선스 추가 옵션은 선택을 해제한 채 **Create repository**를 누릅니다.
3. 이 프로젝트 폴더에서 터미널을 열고 아래 명령을 한 줄씩 실행합니다. 이 명령은 PC에서 첫 커밋을 만들었고 `origin`을 아직 등록하지 않은 경우에 사용합니다. 로그인 창이 뜨면 `ch-asahi` 계정으로 진행합니다.

   ```sh
   git remote add origin https://github.com/ch-asahi/pdf-merger.git
   git push -u origin main
   ```

4. [GitHub 저장소](https://github.com/ch-asahi/pdf-merger)를 새로고침해 `README.md`, `package.json`, `public`이 표시되는지 확인합니다.

## Vercel에 배포하기

1. [Vercel 대시보드](https://vercel.com/dashboard)에서 **Add New → Project**를 누릅니다.
2. GitHub 계정을 연결한 뒤 `ch-asahi/pdf-merger` 옆의 **Import**를 누릅니다. 저장소가 목록에 없으면 GitHub 연결 설정에서 `pdf-merger`에 대한 접근을 허용합니다.
3. 다음 설정을 확인합니다. 프레임워크, 빌드 명령, 출력 폴더는 `vercel.json`에도 설정되어 있습니다.

   | 항목 | 설정값 |
   | --- | --- |
   | Framework Preset | Vite |
   | Root Directory | 저장소 루트 `./` |
   | Install Command | 기본값 사용 (`pnpm-lock.yaml` 자동 감지) |
   | Build Command | `npm run build` |
   | Output Directory | `dist` |
   | Environment Variables | 비워 둠 |

4. **Deploy**를 누릅니다. 완료 화면에서 **Visit**을 눌러 배포 주소를 엽니다. 이후 `main`에 변경 사항을 올리면 Vercel이 새 버전을 배포합니다. [Vercel 공식 Git 배포 안내](https://vercel.com/docs/git)

### 배포 직후 확인하기

1. 배포 주소에서 파일 병합 화면이 열리는지 확인합니다.
2. PDF 하나와 `한글 테스트 10나노 35%`가 들어 있는 TXT 하나를 추가합니다. **목차 페이지 삽입**을 켠 뒤 **병합하기**를 눌러 결과 PDF의 목차와 TXT 본문에 한글이 정상적으로 나오는지 확인합니다.
3. 글꼴 요청을 확인하려면 테스트 전에 Chrome 또는 Edge에서 **F12 → Network(네트워크)** 탭을 엽니다. **Disable cache(캐시 사용 중지)**를 체크하고 페이지를 새로고침한 뒤 2단계를 실행합니다. 필터 칸에 `ttf`를 입력하고 `NanumGothic-Regular.ttf`와 `NotoSansKR.ttf` 두 요청의 **Status**가 `200`인지 확인합니다. 글꼴은 필요할 때 처음 로드됩니다.

## 사용하기

- 파일을 드래그하거나 **파일 선택**으로 추가합니다. 자연 정렬은 파일명의 숫자 묶음을 차례대로 비교하고, 숫자가 없는 파일은 뒤에서 이름순으로 정렬합니다. 파일 옆 손잡이를 끌거나 위·아래 버튼을 눌러 순서를 바꿀 수 있습니다. 파일을 더 추가하면 마지막으로 선택한 정렬 기준을 다시 적용합니다.
- **목차 이름 자동 생성**으로 방식을 고르고 목록에서 직접 수정할 수 있습니다. 직접 수정한 이름과 불러온 이름을 유지합니다. 이름을 지우고 입력칸 밖을 클릭하면 자동 이름으로 되돌아갑니다. PDF 문서 제목은 하나뿐인 최상위 북마크, 메타데이터 제목, 첫 페이지에서 가장 큰 글씨, 밑줄을 공백으로 바꾼 파일명 순으로 선택합니다. 장 제목과 파일명 형태의 메타데이터는 건너뜁니다.
- 암호가 걸렸거나 손상되었거나 PDF 형식이 아닌 파일은 목록에서 이유를 확인하고 삭제할 수 있습니다. 암호 PDF는 비밀번호를 입력해 브라우저에서 잠금을 해제할 수 있습니다. 병합 시 문제 파일을 제외하기 전에 확인합니다.
- **PDF 북마크**와 **원본 북마크 포함**은 기본으로 켜져 있습니다. 원본 북마크는 해당 파일의 북마크 아래에 표시됩니다. **목차 페이지 삽입**은 별도로 켤 수 있습니다. 목록의 총 페이지 수는 본문 기준이며, 저장 완료 메시지는 목차를 포함한 결과 페이지 수를 보여줍니다.
- **기존 병합 파일 불러오기**로 결과 PDF를 열면 항목 이름과 페이지 범위가 복원됩니다. 새 파일을 추가하고 병합하면 기존 목차 페이지를 제외한 본문을 재사용합니다. 일반 PDF를 이 버튼으로 불러오면 목록 맨 앞에 한 항목으로 표시됩니다.
- TXT는 UTF-8을 먼저 확인하고 EUC-KR로 다시 읽습니다. PDF로 만들 때 A4에 줄바꿈과 페이지 나눔을 적용하고 나눔고딕을 내장합니다. 마지막 1~2줄만 남으면 앞 페이지에 함께 넣습니다. TXT만 있으면 파일명 구분선을 넣은 UTF-8 TXT로도 저장할 수 있습니다.
- **자막/스크립트 모드**를 켜면 TXT를 PDF로 만들 때 단순 줄바꿈을 공백으로 바꾸고 빈 줄을 문단 구분으로 사용합니다. 마침표·물음표 뒤의 줄바꿈은 유지하거나 공백으로 연결할 수 있습니다. 모드는 기본으로 꺼져 있습니다.
- PDF 한 개당 128 MiB, TXT 한 개당 8 MiB, 전체 256 MiB까지 추가할 수 있습니다. 실제 처리 가능 용량은 기기 메모리와 문서 구조에 따라 달라집니다. 암호 해제는 별도 브라우저 워커에서 실행되며, 30초 안에 종료되지 않으면 중단하고 다시 시도할 수 있습니다.

목차 페이지에는 Noto Sans KR을, TXT 본문에는 나눔고딕과 정적 TTF 보조 글꼴인 Noto Sans 및 Noto Sans Symbols를 내장합니다. TXT 본문은 글자별 글꼴의 폭으로 줄바꿈하고 표시하지 못한 문자를 병합 후 파일별로 안내합니다. [Noto Sans KR 라이선스](public/NotoSansKR-OFL.txt), [나눔고딕 라이선스](public/NanumGothic-OFL.txt), [보조 글꼴 라이선스](public/Noto-OFL.txt)

`npm test`를 실행하면 PDF.js로 추출한 텍스트와 원문을 비교하고, 줄 끝의 여백과 저장된 북마크 이름을 검사할 수 있습니다.

제공된 `01_링크와북마크.pdf`의 내부 링크와 원본 북마크도 검사하려면 PowerShell에서 `LINKS_PDF`에 테스트 파일 경로를 지정하고 실행합니다.

```powershell
$env:LINKS_PDF = (Resolve-Path -LiteralPath '../병합테스트/3_PDF특수케이스/01_링크와북마크.pdf').Path
npm test
```
