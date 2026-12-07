import { displayDateTime } from './account.mjs';

const number = new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1});
const time = new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const capacity = new Intl.NumberFormat('ja-JP',{maximumFractionDigits:2});
const bucketLabels = {
  'receipts-private':'レシートとレシピの読み取り',
  'kondate-meal-photos':'家族の料理写真',
  'kondate-shared-recipe-photos':'みんなの写真',
  'kondate-feedback-attachments':'ご意見の添付',
};

export function usageLevel(percent) {
  return percent >= 90 ? 'danger' : percent >= 70 ? 'caution' : 'normal';
}

function formatBytes(bytes) {
  if (bytes > 0 && bytes < 10_000) return capacity.format(bytes/1_000) + ' KB';
  return capacity.format(bytes/1_000_000) + ' MB';
}

function usageMeter(name, {bytes, percent}, id) {
  const level = usageLevel(percent);
  const label = number.format(Math.floor(percent*10)/10) + '％';
  return `<div class="usage-meter" data-level="${level}">
    <div class="usage-summary"><span id="${id}">${name}</span><strong>${label}</strong></div>
    <progress class="usage-bar" max="100" value="${Math.max(0,Math.min(100,percent))}" aria-labelledby="${id}" aria-valuetext="${label}"></progress>
    <small>${formatBytes(bytes)}</small>
    ${level === 'danger' ? '<p class="usage-alert">容量がいっぱいに近い</p>' : ''}
  </div>`;
}

const row = (label,value) => `<div class="list-row usage-row"><dt>${label}</dt><dd>${value}</dd></div>`;
const count = (label,value,unit='件') => row(label,number.format(value)+' '+unit);
const section = (title, items) => `<section class="screen-section"><h2>${title}</h2><dl class="surface">${items}</dl></section>`;

function bucketRows(buckets) {
  const known = Object.entries(bucketLabels).filter(([key]) => Object.hasOwn(buckets,key));
  const other = Object.entries(buckets).filter(([key]) => !Object.hasOwn(bucketLabels,key));
  return known.map(([key,label])=>row(label,formatBytes(buckets[key]))).join('') +
    (other.length ? row('その他のファイル',formatBytes(other.reduce((total,[,bytes])=>total+bytes,0))) : '');
}

function receiptWorkerStatus(lastSeen, checkedAt) {
  const last = Date.parse(lastSeen);
  const checked = Date.parse(checkedAt);
  const age = Math.max(0,checked-last);
  if (!Number.isFinite(age)) return {level:'unknown',text:'動作を確認できません'};
  if (age > 5*60_000) return {level:'danger',text:`止まっています（最後 ${time.format(last)}）`};
  return {level:'normal',text:`動いています（${Math.floor(age/60_000)}分前）`};
}

export function usageView(stats, failed, invitePanel = '') {
  if (failed) return invitePanel + '<p class="surface usage-state" role="status">使用状況を読み込めませんでした。</p>';
  if (!stats) return invitePanel + '<p class="surface usage-state" role="status">読み込み中…</p>';
  const {accounts,database,storage,receipts} = stats;
  const finished = receipts.last_finished_at ? displayDateTime(receipts.last_finished_at) : '記録なし';
  const worker = receiptWorkerStatus(receipts.worker_last_seen_at,stats.checked_at);
  return `<p class="surface usage-state usage-worker" role="status" data-level="${worker.level}">レシート読み取り：<strong>${worker.text}</strong></p>
  ${invitePanel}
  <section class="screen-section usage-capacity"><h2>容量</h2><div class="surface">
    ${usageMeter('データベース',database,'usage-database')}${usageMeter('ファイル保存',storage,'usage-storage')}
    <details><summary class="list-row"><span>ファイルの内訳</span><img class="icon" alt="" aria-hidden="true" src="./icons/chevron-right.svg"></summary><dl>${bucketRows(storage.buckets) || '<div class="list-row">ファイルなし</div>'}</dl></details>
  </div></section>
  ${section('利用者',count('アカウント',accounts.total,'人') + count('世帯',stats.households,'世帯') +
    count('今月使った人',accounts.active_this_month,'人') + count('過去7日のログイン',accounts.login_7_days,'人') +
    count('過去30日のログイン',accounts.login_30_days,'人'))}
  ${section('写真とご意見',count('みんなの写真・表示中',stats.shared_photos.visible,'枚') +
    count('みんなの写真・報告あり',stats.shared_photos.reported,'枚') + count('家族の料理写真',stats.family_photos,'枚') +
    count('未対応のご意見',stats.pending_feedback))}
  ${section('レシート読み取り',count('待ち',receipts.waiting) + row('最後の完了',finished) +
    (!receipts.last_finished_at && receipts.last_received_at ? row('完了分の受付日時',displayDateTime(receipts.last_received_at)) : ''))}
  <footer class="screen-section usage-footer">
    <p>今月使った人はログインとセッション更新で集計。</p>
    <p>最後に取り直した時刻 <time>${displayDateTime(stats.checked_at)}</time></p>
    <p>Supabase Freeの上限　DB 500 MB・ファイル保存 1 GB</p>
  </footer>`;
}
