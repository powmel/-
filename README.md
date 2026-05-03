# 拡張機能の説明を日本語で表示

VS Code / Cursor の拡張機能 Marketplace にある README や説明文を取得し、日本語訳を別パネルで表示する拡張機能です。

VS Code 本体の表示言語を日本語にしても、各拡張機能の Marketplace 説明は作者が用意した言語のまま表示されることがあります。この拡張は、その説明文を読めるようにするための補助ツールです。

## できること

- コマンドパレットから拡張機能 ID（例: `ms-python.python`）を入力して日本語訳を表示
- インストール済み拡張機能から選んで日本語訳を表示
- Marketplace の短い説明、README の抜粋、バージョン、公開者などを表示
- 翻訳サービスを設定で切り替え
  - `myMemory`（既定、API キー不要）
  - `libreTranslate`
  - `custom`

## 使い方

1. このフォルダーを VS Code / Cursor で開きます。
2. 拡張機能開発ホストで起動します。
   - VS Code の場合: `F5`
   - Cursor の場合も VS Code 拡張開発と同じ手順で起動できます。
3. コマンドパレットで次のいずれかを実行します。
   - `拡張機能の説明を日本語で表示: ID を入力`
   - `拡張機能の説明を日本語で表示: インストール済みから選択`

## 設定

| 設定 | 既定値 | 説明 |
| --- | --- | --- |
| `extensionJaDescriptions.translationProvider` | `myMemory` | 使用する翻訳サービス |
| `extensionJaDescriptions.sourceLocale` | `en` | 翻訳元言語 |
| `extensionJaDescriptions.targetLocale` | `ja` | 翻訳先言語 |
| `extensionJaDescriptions.libreTranslateEndpoint` | `https://libretranslate.com/translate` | LibreTranslate 互換エンドポイント |
| `extensionJaDescriptions.libreTranslateApiKey` | 空 | LibreTranslate の API キー |
| `extensionJaDescriptions.customEndpoint` | 空 | カスタム翻訳エンドポイント |
| `extensionJaDescriptions.customHeaders` | `{}` | カスタムエンドポイントに送る HTTP ヘッダー |
| `extensionJaDescriptions.maxReadmeCharacters` | `12000` | 翻訳対象にする README の最大文字数 |

### custom provider の形式

`custom` を選ぶと、拡張機能は次の JSON を `POST` します。

```json
{
  "q": "Text to translate",
  "source": "en",
  "target": "ja"
}
```

レスポンスは次のいずれかの形式を想定しています。

```json
{ "translatedText": "翻訳結果" }
```

または

```json
{ "translation": "翻訳結果" }
```

## 注意

- VS Code / Cursor の拡張機能ビュー自体を直接書き換えることはできないため、翻訳結果は専用の Webview パネルで表示します。
- Marketplace と翻訳サービスへネットワークアクセスします。
- README が非常に長い場合は、設定値までの先頭部分だけを翻訳します。
