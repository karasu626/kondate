const allowed = /^(image\/(jpeg|png|webp|heic|heif))$/i;

export async function resizeMealPhoto(file, mode = false) {
  const scan = mode === true;
  const shared = mode === 'shared';
  const receipt = mode === 'receipt';
  const limit = shared ? 400_000 : scan || receipt ? 1_600_000 : 170_000;
  const sizes = receipt ? [2000] : scan ? [2200,1800,1400] : shared ? [1280,1024,768,512] : [1200,960,768];
  if (!file?.size || file.size > 24_000_000 || (file.type && !allowed.test(file.type))) {
    throw new Error('24MB以下のJPEG・PNG・WebP・HEIC画像を選んでください。');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('写真を開けませんでした。JPEGで選び直してください。'); }
    const canvas = document.createElement('canvas');
    const draw = canvas.getContext('2d', { alpha: false });
    let blob;
    for (const cap of sizes) {
      const scale = Math.min(1, cap / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      draw.fillStyle = '#fff';
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.72]) {
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.size <= limit) return blob;
      }
    }
    if (!blob || blob.size > (shared ? limit : 2_000_000)) throw new Error('写真を小さくできませんでした。');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function mealShareChoice(enabled = false) {
  return `<label class="list-row share-opt-in">
    <span>この写真をみんなのレシピ写真にする</span>
    <input type="checkbox" name="share-meal" aria-describedby="meal-share-guidance" ${enabled ? 'checked' : ''}></label>
    <p id="meal-share-guidance" class="muted share-guidance" ${enabled ? '' : 'hidden'}>ログインしている全員に見えます。顔・人・家の中が写っていない料理の写真を選んでください。</p>`;
}

export function mealSearchLinks(name) {
  const keyword = encodeURIComponent(name);
  return {
    cookpad: 'https://cookpad.com/jp/search/' + keyword,
    kurashiru: 'https://www.kurashiru.com/search?query=' + keyword,
  };
}

export const photoReportReasons = {
  not_food:'料理ではない', private_scene:'人や家が写っている', offensive:'不快',
};

export function sharedPhotoViews({ e, title, icon }) {
  const image = (id, alt = '') => `<img class="shared-image" data-shared-photo="${e(id)}" alt="${e(alt)}" hidden>`;
  return {
    image,
    gallery(rows) {
      if (!rows.length) return '';
      return `<section class="screen-section"><h2>みんなの写真 ${rows.length}枚</h2>
        <ul class="plain shared-gallery" aria-label="みんなの写真" tabindex="0">
        ${rows.map((row, index) => `<li class="surface">${image(row.id, '料理の写真 ' + (index+1))}
          <div class="shared-photo-actions">
            <button type="button" class="quiet" data-action="shared-report" data-id="${e(row.id)}">この写真を報告</button>
            ${row.mine ? `<button type="button" class="quiet" data-action="shared-remove" data-id="${e(row.id)}">みんなの写真から外す</button>` : ''}
          </div></li>`).join('')}</ul></section>`;
    },
    review(rows, active, page, name, hasNext, owner) {
      return `<div class="segments" role="group" aria-label="写真の表示">
        <button type="button" data-action="shared-review-filter" data-id="reported" aria-pressed="${!active}">確認待ち</button>
        <button type="button" data-action="shared-review-filter" data-id="active" aria-pressed="${active}">表示中</button></div>
        <p class="empty">非表示にした写真は運営者が確認します</p>
        ${rows == null ? '<p class="empty">読み込み中…</p>' : rows.length ? `<ul class="plain shared-review">${rows.map(row=>`
          <li class="surface"><h2>${e(name(row.recipe_id))}</h2>
            ${row.reason ? `<p>${e(photoReportReasons[row.reason] ?? '確認担当が非表示にした写真')}</p>` : ''}
            ${row.state !== 'removed' ? image(row.id, name(row.recipe_id)) : '<p>写真の削除を確認してください。</p>'}
            <div class="shared-photo-actions">
              ${row.state === 'visible' ? `<button type="button" class="quiet" data-action="shared-hide" data-id="${e(row.id)}">非表示にする</button>` :
                row.state === 'reported' && (row.can_restore ?? owner) ? `<button type="button" class="quiet" data-action="shared-restore" data-id="${e(row.id)}">戻す</button>` : ''}
              ${owner && row.state !== 'visible' ? `<button type="button" class="quiet" data-action="shared-delete" data-id="${e(row.id)}">削除</button>` : ''}
            </div>
          </li>`).join('')}</ul>` : '<p class="empty">写真はありません。</p>'}
        ${page || hasNext ? `<div class="shared-photo-actions">
          ${page ? '<button type="button" class="quiet" data-action="shared-review-page" data-id="-1">前へ</button>' : ''}
          ${hasNext ? '<button type="button" class="quiet" data-action="shared-review-page" data-id="1">次へ</button>' : ''}
        </div>` : ''}`;
    },
    moderators(rows) {
      return title('モデレーター') + `<form class="surface settings-form" data-form="moderator">
        <label class="field"><span>メールアドレス</span><input name="email" type="email" maxlength="254" autocomplete="off" required></label>
        <div class="actions"><button class="primary">モデレーターを追加</button></div></form>
        <section class="screen-section"><h2>モデレーター一覧</h2>
        ${rows?.length ? `<ul class="plain surface">${rows.map(row=>`<li class="list-row">
          <span>${e(row.masked_email)}</span><button class="quiet" type="button" data-action="remove-moderator" data-id="${e(row.id)}">外す</button></li>`).join('')}</ul>` :
          rows ? '<p class="empty">登録されていません。</p>' : '<p class="empty">読み込み中…</p>'}</section>`;
    },
    dialog(action) {
      if (!action) return '';
      const labels = { report:'この写真を報告', remove:'みんなの写真から外す', delete:'写真を削除', 'remove-moderator':'モデレーターを外す' };
      return `<dialog class="sheet" aria-labelledby="shared-dialog-title"><div class="sheet-head">
        <h2 id="shared-dialog-title">${labels[action.kind]}</h2>
        <button class="icon-button" data-action="close-shared-dialog" type="button" aria-label="閉じる">${icon('x')}</button></div>
        <form class="settings-form" data-form="shared-photo-action">
        ${action.kind === 'report' ? `<fieldset><legend>報告の理由</legend>${Object.entries(photoReportReasons).map(([value,label]) =>
          `<label class="list-row"><span>${label}</span><input type="radio" name="reason" value="${value}" required></label>`).join('')}</fieldset>` :
          `<p>${action.kind === 'remove' ? '家族の料理の記録には写真が残ります。' : 'この操作を行いますか？'}</p>`}
        <div class="actions"><button class="primary">${action.kind === 'report' ? '報告する' : action.kind === 'delete' ? '削除する' : '外す'}</button></div>
        </form></dialog>`;
    },
  };
}
