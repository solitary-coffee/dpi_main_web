# 従来どおりブラウザーから本番へ適用する

ローカル端末は使用しない。GitHub、Cloudflare Dashboard、AWS Management Consoleのブラウザー画面だけで適用する。新しいGitHub Actionsのデプロイ基盤は追加しない。

## 1. Cloudflare D1を確認

すでにPR #33適用時に `0006_admin_center_and_reuse_mail.sql` を実行済みなら、この作業で追加のD1マイグレーションは不要。
未適用の場合だけCloudflare Dashboardで次を開く。

`Workers & Pages` → `D1 SQL database` → `dpi-newsletter` → `Console`

PR #33の `migrations/0006_admin_center_and_reuse_mail.sql` を開き、SQLを上から順にConsoleへ貼り付けて実行する。すべて追加項目のため、現行Workerの動作には影響しない。

実行後、`newsletter_campaigns` に `recipient_groups`、`delivery_slots`、`target_server_ids`、`newsletter_deliveries` に `recipient_email`、`recipient_kind`、`recipient_reference` があることを確認する。

## 2. CloudflareのSecretを確認

Cloudflare Dashboardで次を開く。

`Workers & Pages` → `main-dpi` → `Settings` → `Variables and Secrets`

次をSecretとして登録または確認する。値をGitHubへ保存しない。

| Secret | 用途 |
|---|---|
| `ADMIN_EMAILS` | 管理を許可するメールアドレス（複数はカンマ区切り） |
| `DISCORD_BOT_TOKEN` | 許可済みサーバーへのお知らせ投稿 |
| `AWS_CHANNEL_DIRECTORY_URL` | AWS配信先・運用情報APIのURL |
| `AWS_CHANNEL_DIRECTORY_TOKEN` | 上記APIのBearer token |
| `STATUSPAGE_API_KEY` | Atlassian Statuspageの管理APIキー |

既存の `ACCESS_AUD`、`ACCESS_TEAM_DOMAIN`、メール配信、reCAPTCHA、Discord OAuthのSecretもそのまま維持する。

## 3. GitHubで今回のPRをマージ

GitHubで今回の管理センター拡張PRを開き、変更内容とテスト結果を確認してマージする。

従来のCloudflare Git連携が `main` の更新を検知し、`main-dpi` をデプロイする。Cloudflare DashboardのDeploymentsで成功を確認する。

## 4. AWSをブラウザー内のCloudShellから更新

AWS Management Console右上のCloudShellを開く。CloudShellはブラウザー内で動作するため、ローカル端末は不要。

リポジトリを取得し、PRマージ後の `main` をSAMで更新する。

```bash
git clone https://github.com/solitary-coffee/dpi_main_web.git
cd dpi_main_web/aws/channel-directory-api
sam build
sam deploy --guided
```

既存スタックを更新するため、次を既存設定に合わせる。

| 項目 | 値 |
|---|---|
| Stack Name | 既存のチャンネル検索APIスタック |
| Region | 既存スタックと同じリージョン |
| `DirectoryApiToken` | 現在使用中のtoken |
| `TableName` | 現在の配信先テーブル |
| `MonitoredTableNames` | 管理画面で監視するDynamoDBテーブル名（カンマ区切り） |
| `HomeServerTableName` | `DPI-BackupFleetState-v51` |
| `StateTableName` | `DPI-BackupFleetState-v51` |
| `OperatingRegions` | `ap-northeast-1,ap-northeast-3` |
| `AutoMonitorFunction` | `dpi-backup-auto-failover-monitor` |
| `IngestEndpoints` | テンプレート既定値の東京・大阪 `/ingest` URL |
| `IngestHmacParameter` | `/dpi-bot/final-backup/hmac-secret` |
| `DmdataApiKeyParameter` | `/dpi-bot/dmdata/api-key` |

### DMDATA APIキーをブラウザーで保存

AWS Management Consoleで `Systems Manager` → `Parameter Store` → `Create parameter` を開き、次の内容で作成する。

| 項目 | 値 |
|---|---|
| Name | `/dpi-bot/dmdata/api-key` |
| Tier | Standard |
| Type | SecureString |
| Value | DMDATAコントロールパネルで発行したAPIキー |

APIキーには、少なくとも `telegram.list`、`telegram.data`、`gd.eew` と、参照する契約区分（地震・気象・予報・定時・火山・緊急地震速報）の取得権限を付ける。キーの値はGitHub、Cloudflare、SAMパラメータへ直接保存しない。

CloudFormationの変更セットを確認し、既存スタックの更新として実行する。新規スタックを作らない。

## 5. ブラウザーで動作確認

Cloudflare Accessでログインし、次を確認する。

1. `https://dpi-bot.com/site/admin-center/` でCloudflare、AWS、自宅サーバー、システムモード、配信枠件数、ログを確認
2. `https://dpi-bot.com/site/reuse-admin/` で申請の閲覧・編集・審査を確認
3. `https://dpi-bot.com/site/mail-admin/` でメール、二次利用者、Discordサーバー、配信枠、対象サーバーを選択
4. 対象件数とプレビューを確認して下書きを保存
5. 最初は管理用のテスト対象だけを選び、配信後の送信数・失敗数・ログを確認
6. EC2は状態表示を確認してから管理対象の1台で起動・停止ボタンの確認入力までを確認
7. XMLはテスト電文を読み込み、プレビュー内容と配信枠件数を確認する。実配信が不要な場合は「XMLを配信」を押さない
8. `https://dpi-bot.com/site/status-admin/` でコンポーネント、インシデント、メンテナンスを確認する。最初はコンポーネント状態を変更せず一覧取得だけを確認する
9. `https://dpi-bot.com/site/xml-admin/` でDMDATA過去受信を20件取得し、1件だけXMLへ読み込む。配信済み・未配信・未対応形式の表示を確認し、実配信前に配信枠と経路を再確認する
10. `https://dpi-bot.com/site/delivery-flow-admin/` で上流API、自宅サーバー、東京・大阪の高速系統、SQS、バックアップ系統を確認する。待機用EC2の停止が異常件数に入らないことを確認する
11. `https://dpi-bot.com/site/cdn-admin/` で有料画像CDN（R2・S3 + CloudFront）の保存量、今月のアップロード数、稼働状態、送信方式、推定費用（月末見込み・予算500円）を確認する。集計はBotの画像ワーカーが1時間ごとに非公開R2バケット `dpi-image-cdn-meta` の `admin-stats.json` へ保存し、main-dpi はR2バインディング `IMAGE_CDN_META`（`wrangler.jsonc`）で読み取るだけ（画像の公開バケットはバインドしない）
12. `https://dpi-bot.com/site/access-admin/` で閲覧数（今はアドベントカレンダーの記事ごと・日別・参照元）を確認する。アクセス記録（D1 `access_log_events`）を読み取りだけで集計する

Cloudflare AccessのSelf-hosted applicationには、ほかの管理画面と同じポリシーで次のパスを追加する。

- `https://dpi-bot.com/site/status-admin`
- `https://dpi-bot.com/site/status-admin/*`
- `https://dpi-bot.com/site/delivery-flow-admin`
- `https://dpi-bot.com/site/delivery-flow-admin/*`
- `https://dpi-bot.com/site/cdn-admin`
- `https://dpi-bot.com/site/cdn-admin/*`
- `https://dpi-bot.com/site/access-admin`
- `https://dpi-bot.com/site/access-admin/*`

管理操作はすべて上記Web画面から行う。日常運用でCloudflareやAWSのコンソールを開く必要はない。
