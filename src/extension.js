const vscode = require('vscode');

const EXTENSION_QUERY_URL = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const MARKETPLACE_BASE_URL = 'https://marketplace.visualstudio.com/items';
const CONFIG_SECTION = 'extensionJaDescriptions';

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('extension-ja-descriptions.translateById', translateById),
    vscode.commands.registerCommand('extension-ja-descriptions.translateInstalled', translateInstalled)
  );
}

function deactivate() {}

async function translateById() {
  const extensionId = await vscode.window.showInputBox({
    title: '拡張機能 ID を入力',
    prompt: '例: ms-python.python',
    placeHolder: 'publisher.name',
    validateInput(value) {
      return /^[^.\s]+\.[^.\s]+$/.test(value.trim()) ? undefined : 'publisher.name の形式で入力してください。';
    },
  });

  if (!extensionId) {
    return;
  }

  await showTranslatedExtension(extensionId.trim());
}

async function translateInstalled() {
  const extensions = vscode.extensions.all
    .filter((extension) => !extension.packageJSON.isBuiltin)
    .map((extension) => ({
      label: extension.id,
      description: extension.packageJSON.displayName || extension.packageJSON.name,
      detail: extension.packageJSON.description,
      extensionId: extension.id,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (extensions.length === 0) {
    vscode.window.showInformationMessage('インストール済みのユーザー拡張機能が見つかりませんでした。');
    return;
  }

  const selected = await vscode.window.showQuickPick(extensions, {
    title: '日本語で説明を表示する拡張機能を選択',
    matchOnDescription: true,
    matchOnDetail: true,
  });

  if (!selected) {
    return;
  }

  await showTranslatedExtension(selected.extensionId);
}

async function showTranslatedExtension(extensionId) {
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `${extensionId} の Marketplace 説明を日本語化しています`,
        cancellable: false,
      },
      async () => {
        const metadata = await fetchMarketplaceMetadata(extensionId);
        const config = getConfig();
        const sourceText = extractReadableDescription(metadata, config.maxReadmeCharacters);

        if (!sourceText) {
          throw new Error('Marketplace の説明文を取得できませんでした。');
        }

        const translatedText = await translateText(sourceText, config);
        await openPreview(metadata, sourceText, translatedText, config);
      }
    );
  } catch (error) {
    vscode.window.showErrorMessage(`日本語説明の表示に失敗しました: ${getErrorMessage(error)}`);
  }
}

async function fetchMarketplaceMetadata(extensionId) {
  const response = await fetch(EXTENSION_QUERY_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json;api-version=7.2-preview.1',
      'Content-Type': 'application/json',
      'User-Agent': 'extension-ja-descriptions',
    },
    body: JSON.stringify({
      filters: [
        {
          criteria: [
            {
              filterType: 7,
              value: extensionId,
            },
          ],
          pageNumber: 1,
          pageSize: 1,
          sortBy: 0,
          sortOrder: 0,
        },
      ],
      flags: 914,
    }),
  });

  if (!response.ok) {
    throw new Error(`Marketplace API が ${response.status} を返しました。`);
  }

  const body = await response.json();
  const extension = body.results?.[0]?.extensions?.[0];

  if (!extension) {
    throw new Error(`${extensionId} が Marketplace で見つかりませんでした。`);
  }

  const readmeSource = findFileSource(extension, 'Microsoft.VisualStudio.Services.Content.Details');
  const changelogSource = findFileSource(extension, 'Microsoft.VisualStudio.Services.Content.Changelog');

  return {
    extensionId,
    displayName: extension.displayName,
    shortDescription: extension.shortDescription,
    publisher: extension.publisher?.displayName || extension.publisher?.publisherName,
    version: extension.versions?.[0]?.version,
    lastUpdated: extension.lastUpdated,
    readme: await fetchTextAsset(readmeSource),
    changelog: await fetchTextAsset(changelogSource),
  };
}

function findFileSource(extension, assetType) {
  const file = extension.versions?.[0]?.files?.find((candidate) => candidate.assetType === assetType);
  return typeof file?.source === 'string' ? file.source : '';
}

async function fetchTextAsset(source) {
  if (!source) {
    return '';
  }

  if (!/^https?:\/\//i.test(source)) {
    return source;
  }

  const response = await fetch(source, {
    headers: {
      Accept: 'text/markdown,text/plain,*/*',
      'User-Agent': 'extension-ja-descriptions',
    },
  });

  if (!response.ok) {
    return '';
  }

  return response.text();
}

function extractReadableDescription(metadata, maxCharacters) {
  const candidates = [metadata.shortDescription, metadata.readme].filter(Boolean);
  const text = candidates.join('\n\n---\n\n');
  return normalizeMarkdown(text).slice(0, maxCharacters).trim();
}

function normalizeMarkdown(markdown) {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function translateText(text, config) {
  const chunks = splitText(text, 450);
  const translatedChunks = [];

  for (const chunk of chunks) {
    translatedChunks.push(await translateChunk(chunk, config));
  }

  return translatedChunks.join('\n\n').trim();
}

async function translateChunk(text, config) {
  switch (config.translationProvider) {
    case 'libreTranslate':
      return translateWithLibreTranslate(text, config);
    case 'custom':
      return translateWithCustomEndpoint(text, config);
    case 'myMemory':
    default:
      return translateWithMyMemory(text, config);
  }
}

async function translateWithMyMemory(text, config) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', `${config.sourceLocale}|${config.targetLocale}`);

  const response = await fetch(url);
  const body = await parseJsonResponse(response, 'MyMemory');
  const translatedText = body.responseData?.translatedText;

  if (!translatedText) {
    throw new Error('MyMemory から翻訳結果が返りませんでした。');
  }

  return translatedText;
}

async function translateWithLibreTranslate(text, config) {
  const payload = {
    q: text,
    source: config.sourceLocale,
    target: config.targetLocale,
    format: 'text',
  };

  if (config.libreTranslateApiKey) {
    payload.api_key = config.libreTranslateApiKey;
  }

  const response = await fetch(config.libreTranslateEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const body = await parseJsonResponse(response, 'LibreTranslate');

  if (!body.translatedText) {
    throw new Error('LibreTranslate から翻訳結果が返りませんでした。');
  }

  return body.translatedText;
}

async function translateWithCustomEndpoint(text, config) {
  if (!config.customEndpoint) {
    throw new Error('custom provider を使うには customEndpoint を設定してください。');
  }

  const response = await fetch(config.customEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...config.customHeaders,
    },
    body: JSON.stringify({
      q: text,
      source: config.sourceLocale,
      target: config.targetLocale,
    }),
  });
  const body = await parseJsonResponse(response, 'custom provider');

  const translatedText = body.translatedText || body.translation;

  if (!translatedText) {
    throw new Error('custom provider から translatedText が返りませんでした。');
  }

  return translatedText;
}

async function parseJsonResponse(response, providerName) {
  if (!response.ok) {
    throw new Error(`${providerName} が ${response.status} を返しました。`);
  }

  return response.json();
}

function splitText(text, maxLength) {
  const paragraphs = text.split(/\n{2,}/);
  const chunks = [];
  let current = '';

  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;

    if (next.length <= maxLength) {
      current = next;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = '';
    }

    if (paragraph.length <= maxLength) {
      current = paragraph;
      continue;
    }

    chunks.push(...splitLongParagraph(paragraph, maxLength));
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.filter(Boolean);
}

function splitLongParagraph(paragraph, maxLength) {
  const chunks = [];

  for (let index = 0; index < paragraph.length; index += maxLength) {
    chunks.push(paragraph.slice(index, index + maxLength));
  }

  return chunks;
}

async function openPreview(metadata, sourceText, translatedText, config) {
  const document = await vscode.workspace.openTextDocument({
    content: buildPreviewMarkdown(metadata, sourceText, translatedText, config),
    language: 'markdown',
  });

  await vscode.window.showTextDocument(document, {
    preview: false,
    viewColumn: vscode.ViewColumn.Beside,
  });
}

function buildPreviewMarkdown(metadata, sourceText, translatedText, config) {
  const marketplaceUrl = `${MARKETPLACE_BASE_URL}?itemName=${encodeURIComponent(metadata.extensionId)}`;
  const summary = [
    `- 拡張機能 ID: \`${metadata.extensionId}\``,
    metadata.publisher ? `- Publisher: ${metadata.publisher}` : undefined,
    metadata.version ? `- Version: ${metadata.version}` : undefined,
    metadata.lastUpdated ? `- Last updated: ${metadata.lastUpdated}` : undefined,
    `- Marketplace: ${marketplaceUrl}`,
    `- 翻訳プロバイダー: ${config.translationProvider}`,
  ].filter(Boolean);

  return [
    `# ${metadata.displayName || metadata.extensionId}`,
    '',
    ...summary,
    '',
    '## 日本語訳',
    '',
    translatedText,
    '',
    '---',
    '',
    '## 原文',
    '',
    sourceText,
    '',
  ].join('\n');
}

function getConfig() {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);

  return {
    translationProvider: config.get('translationProvider', 'myMemory'),
    sourceLocale: config.get('sourceLocale', 'en'),
    targetLocale: config.get('targetLocale', 'ja'),
    libreTranslateEndpoint: config.get('libreTranslateEndpoint', 'https://libretranslate.com/translate'),
    libreTranslateApiKey: config.get('libreTranslateApiKey', ''),
    customEndpoint: config.get('customEndpoint', ''),
    customHeaders: config.get('customHeaders', {}),
    maxReadmeCharacters: config.get('maxReadmeCharacters', 12000),
  };
}

function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

module.exports = {
  activate,
  deactivate,
};
