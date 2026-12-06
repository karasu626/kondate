export const feedbackKinds = {
  bug:'不具合', fix:'直してほしい所', feature:'欲しい機能', other:'その他',
};
export const feedbackScreens = {
  menu:'献立', stock:'冷蔵庫', receipt:'撮る', budget:'家計簿', settings:'設定', recipe:'レシピ',
};
export const feedbackStatuses = {
  received:'届いた', reviewing:'検討中', planned:'やります', done:'完了', declined:'見送り',
};

const csvCell = value => {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+\-@]/u.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"','""') + '"';
};

const authorLabel = row => row.household_code === '00000000' ? '退会した人' : row.household_code;

export function feedbackCsv(rows) {
  const cells = [['受付日時','世帯番号','種類','画面','本文','状態','返事','同じ意見の件数'],
    ...rows.map(row=>[row.created_at,authorLabel(row),feedbackKinds[row.kind],feedbackScreens[row.screen],
      row.body,feedbackStatuses[row.status],row.reply,row.same_count])];
  return '\uFEFF' + cells.map(row=>row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function feedbackViews({e,icon,field,select,title,dateTime}) {
  const back = (to,label) => `<a class="back" href="#settings${to}">${icon('chevron-left')}${label}</a>`;
  const screenMeta = row => [feedbackKinds[row.kind],feedbackScreens[row.screen]].filter(Boolean).join('・');
  const status = row => `<small class="feedback-status">${e(feedbackStatuses[row.status])}</small>`;
  const duplicate = row => row.same_count > 1 ? `<small class="muted">${row.same_count}件の同じ意見</small>` : '';
  const reply = row => row.reply ? `<div class="feedback-reply"><strong>オーナーからの返事</strong><p>${e(row.reply)}</p></div>` : '';
  const loading = '<p class="empty">読み込み中…</p>';
  const attachment = row => row.attachment ? `<img class="feedback-attachment" alt="添付のスクリーンショット"
    data-feedback-image="${e(row.attachment)}" hidden>` : '';
  const sharedBody = row => `<div class="feedback-meta"><span>${e(screenMeta(row))}</span>${status(row)}</div>
    <p class="feedback-message">${e(row.body)}</p>`;
  return {
    member(rows) {
      return back('','設定') + title('ご意見・直してほしいこと') +
      `<form class="surface settings-form feedback-form" data-form="feedback-send">
        ${field('種類',select('kind',{'':'選んでください',...feedbackKinds},''))}
        ${field('画面（任意）',select('screen',{'':'選択なし',...feedbackScreens},''))}
        ${field('本文（1000字まで）','<textarea name="message" required maxlength="1000" rows="4"></textarea>')}
        <p class="feedback-guidance muted">個人の情報（名前・住所・電話）は書かないでください。</p>
        <input hidden type="file" id="feedback-attachment" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif">
        <button type="button" class="list-row" data-action="feedback-pick">${icon('plus')}<span>スクリーンショットを添付（任意）</span>${icon('chevron-right')}</button>
        <div class="feedback-preview" hidden><img class="feedback-attachment" alt="選んだスクリーンショット">
          <button type="button" class="quiet" data-action="feedback-clear">添付を外す</button></div>
        <div class="actions"><button class="primary">送る</button></div>
      </form>
      <section class="screen-section"><h2>自分が送った意見</h2>
        ${rows == null ? loading : rows.length ? `<ul class="plain feedback-list">${rows.map(row=>`<li class="surface feedback-entry">
          ${sharedBody(row)}${attachment(row)}${reply(row)}
          <div class="feedback-meta"><small class="muted">${e(dateTime(row.created_at))}</small>
          <button type="button" class="quiet" data-action="feedback-ask-withdraw" data-id="${e(row.id)}">取り消す</button></div>
        </li>`).join('')}</ul>` : '<p class="empty">送った意見はまだありません。</p>'}
      </section>`;
    },
    inbox(rows, filters, page) {
      return back('','設定') + title('届いた意見') + `<form class="surface settings-form" data-form="feedback-filter">
        ${field('種類',select('kind',{'':'すべて',...feedbackKinds},filters.kind))}
        ${field('状態',select('status',{'':'すべて',...feedbackStatuses},filters.status))}
        <div class="feedback-meta feedback-tools"><button class="quiet" type="submit">絞り込む</button>
          <button class="quiet" type="button" data-action="feedback-export">CSVを書き出す</button></div></form>
        ${rows == null ? loading : rows.length ? `<ul class="screen-section surface plain">${rows.map(row=>`<li>
          <a class="list-row feedback-inbox-row" href="#settings/feedback-inbox/${e(row.id)}">
            <span><small class="block muted">${e(screenMeta(row))} ${row.is_new ? '・未読' : ''}</small>
              <strong>${e(row.body)}</strong>${duplicate(row)}</span>
              ${status(row)}${icon('chevron-right')}</a></li>`).join('')}</ul>` : '<p class="empty">意見はありません。</p>'}
        ${page || rows?.length === 40 ? `<div class="feedback-tools">
          ${page ? '<button class="quiet" type="button" data-action="feedback-page" data-id="-1">前へ</button>' : ''}
          ${rows?.length === 40 ? '<button class="quiet" type="button" data-action="feedback-page" data-id="1">次へ</button>' : ''}
        </div>` : ''}`;
    },
    detail(row, matches, query) {
      return back('/feedback-inbox','届いた意見') + title('届いた意見') +
        (row === undefined ? loading : row === null ? '<p class="empty">この意見は表示できません。</p>' :
        `<section class="surface feedback-entry">
          ${sharedBody(row)}${attachment(row)}
          <p class="muted feedback-entry-meta">${row.household_code === '00000000' ? '退会した人' : '世帯 ' + e(row.household_code)}　${e(dateTime(row.created_at))}</p>${duplicate(row)}
        </section>
        <form class="screen-section surface settings-form" data-form="feedback-update">
          ${field('状態',select('status',feedbackStatuses,row.status))}
          ${field('返事（400字まで）',`<textarea name="reply" maxlength="400" rows="3">${e(row.reply)}</textarea>`)}
          <div class="actions"><button class="primary">状態と返事を保存</button></div></form>
        <section class="screen-section"><h2>同じ内容をまとめる</h2>
          <form class="surface settings-form" data-form="feedback-find">
            ${field('意見を検索',`<input type="search" name="query" value="${e(query)}" maxlength="100" required>`)}
            <button type="submit" class="quiet">検索する</button>
          </form>
          ${matches ? matches.length ? `<form class="surface settings-form" data-form="feedback-merge">
            ${field('まとめ先', select('destination', {'':'選んでください',...Object.fromEntries(matches.map(other=>[other.id,other.body.slice(0,70)]))},''))}
            <button type="submit" class="quiet">選んだ意見にまとめる</button></form>` : '<p class="empty">一致する意見はありません。</p>' : ''}
        </section>`);
    },
    withdraw() {
      return `<dialog class="sheet" aria-labelledby="feedback-confirm-title"><div class="sheet-head">
        <h2 id="feedback-confirm-title">送った意見を取り消す</h2>
        <button class="icon-button" type="button" data-action="feedback-close" aria-label="閉じる">${icon('x')}</button></div>
        <p>取り消すと送った意見の一覧から外れます。</p>
        <form data-form="feedback-withdraw" class="settings-form"><div class="actions"><button class="primary">取り消す</button></div></form></dialog>`;
    },
  };
}
