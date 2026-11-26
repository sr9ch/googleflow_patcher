# Flow Local Patcher

[![Build](https://github.com/sr9ch/googleflow_patcher/actions/workflows/build.yml/badge.svg)](https://github.com/sr9ch/googleflow_patcher/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/sr9ch/googleflow_patcher)](https://github.com/sr9ch/googleflow_patcher/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Небольшое расширение для **локального тестирования Google Flow**. Когда фронтенд Flow решает, что сессия находится в неподдерживаемой стране, и перенаправляет на `/unsupported-country`, расширение правит этот клиентский route guard в загруженном JavaScript-бандле и не даёт странице уйти на заглушку.

Есть версии для **Chrome/Chromium** и **Firefox**. Работает на **Windows, macOS и Linux**.

> Это неофициальный помощник для локальной разработки. Проект не связан с Google. Он не обходит авторизацию, оплату, квоты и серверные проверки доступа. Используйте его только с теми аккаунтами и материалами, к которым у вас есть доступ.

## Что делает расширение

- Следит за бандлом Flow, который загружается с `www.gstatic.com`.
- Патчит исходник бандла **в памяти** до того, как браузер начнёт его выполнять.
- Заменяет единственный редирект на `/unsupported-country` на пустышку (`return!0;`).
- Сохраняет рабочие fallback-стратегии для старых форм бандла.
- Показывает состояние на значке и выключается одним кликом.
- Если вкладка всё-таки попала на `/unsupported-country`, возвращает её на Flow.

Расширение **не** собирает аналитику, не делает собственных сетевых запросов и не читает содержимое страниц. Оно работает только с `flow.google.com` и бандлом Flow на `www.gstatic.com`.

## Поддерживаемые браузеры

| Браузер | Версия | Установка |
| --- | --- | --- |
| Chrome, Chromium, Edge, Brave, Opera, Vivaldi | Chrome 96+ | Распакованное расширение |
| Firefox Desktop | Firefox 142+ | Подписанный XPI (рекомендуется) или временное дополнение |

Firefox-версия использует `webRequest.filterResponseData` — это API есть только в Firefox. Chromium-версия использует `chrome.debugger` + Fetch API и в Firefox не работает.

## Установка

### Chrome / Chromium

1. Скачайте `flow-local-patcher-chromium-<версия>.zip` из [Releases](https://github.com/sr9ch/googleflow_patcher/releases/latest) и распакуйте.
2. Откройте `chrome://extensions`.
3. Включите **Режим разработчика**.
4. Нажмите **Загрузить распакованное расширение** и выберите папку с `manifest.json`.
5. Откройте <https://flow.google.com/>. На значке должно быть **ON**.

Chrome не позволяет установить обычное распакованное расширение полностью без действий пользователя. Скрипт установки подготовит папку и откроет страницу расширений.

### Firefox

1. Скачайте `flow-local-patcher-firefox-<версия>-signed.xpi` из [Releases](https://github.com/sr9ch/googleflow_patcher/releases/latest).
2. Перетащите `.xpi` в окно Firefox или откройте **Дополнения и темы → шестерёнка → Установить дополнение из файла**.
3. Подтвердите установку.
4. Откройте <https://flow.google.com/>. На значке должно быть **ON**.

Release-XPI подписан Mozilla AMO, поэтому ставится навсегда в обычный Firefox Release. Для неподписанной dev-сборки используйте `about:debugging#/runtime/this-firefox → Загрузить временное дополнение` и выберите `dist/firefox/manifest.json`; временное дополнение исчезнет после закрытия Firefox.

### Установка одной командой

Из исходников:

```bash
# Linux / macOS: подготовить папку Chromium и открыть нужные страницы
./install/install.sh

# только Firefox
./install/install.sh --browser firefox
```

```powershell
# Windows PowerShell
.\install\install.ps1

# только Firefox
.\install\install.ps1 -Browser firefox
```

Скрипты копируют собранное расширение в стабильную пользовательскую папку, открывают страницу дополнений и печатают оставшиеся шаги. Они не меняют профили браузеров в обход самих браузеров.

## Использование

Клик по значку включает и выключает патч:

| Значок | Значение |
| --- | --- |
| `ON` | Включено, ожидает бандл |
| `RUN` | Ждёт загрузку бандла Flow |
| `OK` | Бандл успешно пропатчен |
| `ERR` | Бандл изменился или не удалось применить патч; подробности в подсказке |
| `OFF` | Выключено |

Если расширение включено и вы открываете Flow, оно подключается к вкладке, перехватывает следующий ответ с бандлом и отдаёт браузеру пропатченную копию. После переключения туда-обратно перезагрузите страницу.

## Сборка из исходников

Требования:

- Python 3.9+ (у сборщика нет сторонних зависимостей)
- Node.js 18+ (необязательно; используется для проверки синтаксиса и тестов)

```bash
git clone https://github.com/sr9ch/googleflow_patcher.git
cd googleflow_patcher

python3 scripts/build.py
node tests/patch.test.js
```

Результат:

```text
dist/
├── chromium/                         # распакованное расширение Chrome
├── firefox/                          # распакованное дополнение Firefox
├── flow-local-patcher-chromium-1.0.zip
├── flow-local-patcher-firefox-1.0.xpi    # без подписи
└── SHA256SUMS
```

ZIP/XPI детерминированы: отсортированные записи и фиксированное время 1980-01-01, поэтому повторная сборка того же исходника даёт те же байты.

### Подпись Firefox

Подписанная сборка создаётся через официальный сервис Mozilla:

```bash
export WEB_EXT_API_KEY="user:...:..."
export WEB_EXT_API_SECRET="..."
./platforms/firefox/sign.sh
```

Скрипт собирает расширение, запускает `web-ext sign --channel=unlisted` и кладёт результат в:

```text
dist/flow-local-patcher-firefox-<версия>-signed.xpi
```

Подробности, проверка подписи и смена версии — в [docs/SIGNING.md](docs/SIGNING.md).

## Как это работает

```text
Страница Flow
   │  загружает https://www.gstatic.com/.../AiSandboxAngularFrontend.../m=_b
   ▼
Расширение браузера
   │  получает тело ответа до выполнения
   ▼
src/patch.js
   │  находит return с /unsupported-country
   │  заменяет его на return!0;
   ▼
Браузер выполняет пропатченный бандл
   │  редиректа на unsupported-country нет
   ▼
Страница Flow продолжает загружаться
```

Общий `src/patch.js` пробует три стратегии по порядку:

1. **`route-redirect-v2`** — текущая основная стратегия. Находит единственный строковый литерал `/unsupported-country`, идёт назад до его `return`, вперёд до конца оператора (с учётом кавычек, экранирования и скобок) и заменяет весь оператор на `return!0;`.
2. **`route-guard-v1`** — старая конструкция `if (!call()) return ... "/unsupported-country"`. Заменяется на `if (false)`.
3. **`known-field-accessor-v1`** — ещё более старая форма с полями `31` (region) и `32` (age). Заменяется на `true`.

Если ни одна стратегия не совпала ровно один раз, расширение оставляет оригинальный бандл и показывает `ERR`, а не пытается угадать. Это сделано специально: неверный патч сломает страницу.

Подробнее: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Структура проекта

```text
.
├── src/patch.js                 # общая, независимая от платформы логика патча
├── platforms/
│   ├── chromium/                # MV3 manifest + background на chrome.debugger
│   └── firefox/                 # MV3 manifest + background на webRequest + sign.sh
├── assets/icons/                # SVG-исходник и PNG 16/32/48/128
├── scripts/build.py             # проверка и упаковка обеих платформ
├── tests/patch.test.js          # unit-тесты стратегий патча
├── install/                     # установщики для Linux/macOS и Windows
├── docs/                        # архитектура, диагностика, подпись
└── .github/workflows/build.yml  # CI на Linux, macOS и Windows
```

## Если что-то не работает

| Симптом | Что делать |
| --- | --- |
| Значок `ERR` | Наведите на значок: в подсказке будет ошибка стратегии. Скорее всего, Flow поменял бандл. Откройте issue с текстом ошибки. |
| Flow всё равно уходит на `/unsupported-country` | Убедитесь, что включена только одна копия расширения, и перезагрузите вкладку. Патч должен быть включён до загрузки бандла. |
| Chrome пишет «Debugger is attached» | Так и должно быть: Chromium-версия использует debugger API, чтобы прочитать и заменить тело ответа. После обработки бандла она отключается. |
| Firefox пишет, что дополнение не проверено | Используйте подписанный XPI из Releases. Неподписанные сборки работают только как временные или в Developer Edition/Nightly. |
| После установки ничего не происходит | Откройте `chrome://extensions` или `about:addons`, убедитесь, что расширение включено, и перезагрузите Flow. |
| Сборка падает на `node --check` | Установите Node.js и повторите сборку. |

Подробнее: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Приватность

- Нет телеметрии, аналитики, аккаунтов и удалённой конфигурации.
- Нет собственных сетевых запросов.
- Chromium-версия подключает `chrome.debugger` только к вкладкам Flow и только чтобы прочитать ответ с бандлом.
- Firefox-версия фильтрует только ответы, чей URL совпадает с бандлом Flow на `www.gstatic.com`.
- Расширение хранит только состояние вкл/выкл и последний статус/ошибку локально в storage браузера.

## Безопасность

О проблемах безопасности сообщайте приватно через GitHub Security Advisories. См. [SECURITY.md](SECURITY.md).

## Лицензия

[MIT](LICENSE) © 2026 sr9ch

Google Flow — товарный знак Google LLC. Проект не одобрен Google и не связан с Google.
