'use strict';
/* ==========================================================================
   车库管家 · 交互与表单提交
   ========================================================================== */

/* ---------------- helpers ---------------- */
function formGetter(form) {
  const fd = new FormData(form);
  return k => {
    const v = fd.get(k);
    return v === null || v === undefined ? '' : String(v).trim();
  };
}

async function deleteRecord(url, message) {
  if (!window.confirm(message || '确定删除这条记录？删除后不可恢复。')) return;
  try {
    await api(url, { method: 'DELETE' });
    closeSheet();
    toast('已删除', 'success');
    await refresh();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function fetchOne(path) {
  return api(path);
}

/* ---------------- expense block switching ---------------- */
function toggleExpenseBlocks(form) {
  const cat = form.querySelector('[name=category]');
  const value = cat ? cat.value : '';
  ['fuel', 'charge'].forEach(key => {
    const block = form.querySelector(`[data-block="${key}"]`);
    if (!block) return;
    const show = key === value;
    block.classList.toggle('hidden', !show);
    block.querySelectorAll('input,select,textarea').forEach(el => { el.disabled = !show; });
  });
}

function activeEnergyBlock(form) {
  const catEl = form.querySelector('[name=category]');
  if (!catEl) return null;
  const cat = catEl.value;
  if (cat !== 'fuel' && cat !== 'charge') return null;
  const block = form.querySelector(`[data-block="${cat}"]`);
  if (!block || block.classList.contains('hidden')) return null;
  return { cat, block, unit: cat === 'charge' ? 'kWh' : 'L' };
}

function setNum(el, value, digits) {
  if (!el || value === null || value === undefined || !Number.isFinite(value)) return;
  el.value = String(Number(value.toFixed(digits)));
}

function applyEnergyDefaults(form, cat) {
  const ctx = form._energyCtx;
  if (!ctx || !ctx[cat] || !ctx[cat].last) return;
  const meta = ctx[cat].last;
  const block = form.querySelector(`[data-block="${cat}"]`);
  if (!block) return;
  const priceEl = block.querySelector('[name=unit_price]');
  if (priceEl && !priceEl.value && meta.unit_price) priceEl.value = meta.unit_price;
  const mileage = form.querySelector('[name=mileage]');
  if (mileage && meta.mileage) mileage.placeholder = '上次 ' + Number(meta.mileage).toLocaleString('zh-CN') + ' km';
}

function isDirty(form, name) {
  return form.dataset[name + 'Dirty'] === '1';
}

function setNumFresh(form, name, value, digits, el) {
  if (!el || value === null || value === undefined || !Number.isFinite(value)) return;
  if (isDirty(form, name)) return;
  el.value = String(Number(value.toFixed(digits)));
}

function recalcExpense(form, changed) {
  const active = activeEnergyBlock(form);
  if (!active) { updateExpensePreview(form); return; }
  if (changed && ['volume', 'unit_price', 'amount'].indexOf(changed) === -1) {
    updateExpensePreview(form);
    return;
  }
  if (!changed && form._editingId) { updateExpensePreview(form); return; }
  const volEl = active.block.querySelector('[name=volume]');
  const priceEl = active.block.querySelector('[name=unit_price]');
  const amtEl = form.querySelector('[name=amount]');
  let volume = volEl ? numOrNull(volEl.value) : null;
  let price = priceEl ? numOrNull(priceEl.value) : null;
  let amount = amtEl ? numOrNull(amtEl.value) : null;
  if (changed === 'volume') {
    if (volume !== null && price !== null) amount = volume * price;
    else if (volume !== null && volume > 0 && amount !== null) price = amount / volume;
  } else if (changed === 'unit_price') {
    if (price !== null && volume !== null) amount = volume * price;
    else if (price !== null && price > 0 && amount !== null) volume = amount / price;
  } else if (changed === 'amount') {
    if (amount !== null && price !== null && price > 0) volume = amount / price;
    else if (amount !== null && volume !== null && volume > 0) price = amount / volume;
  } else if (volume !== null && price !== null) {
    amount = volume * price;
  }
  if (changed !== 'volume') setNumFresh(form, 'volume', volume, 2, volEl);
  if (changed !== 'unit_price') setNumFresh(form, 'unit_price', price, 3, priceEl);
  if (changed !== 'amount') setNumFresh(form, 'amount', amount, 2, amtEl);
  updateExpensePreview(form);
}

function updateExpensePreview(form) {
  if (!form) return;
  form.querySelectorAll('[data-energy-tip]').forEach(tip => {
    tip.style.display = 'none';
    tip.textContent = '';
  });
  const active = activeEnergyBlock(form);
  if (!active) return;
  const tip = active.block.querySelector('[data-energy-tip]');
  if (!tip) return;
  const volEl = active.block.querySelector('[name=volume]');
  const priceEl = active.block.querySelector('[name=unit_price]');
  const volume = volEl ? numOrNull(volEl.value) : null;
  const price = priceEl ? numOrNull(priceEl.value) : null;
  const amount = numOrNull((form.querySelector('[name=amount]') || {}).value);
  const mileage = numOrNull((form.querySelector('[name=mileage]') || {}).value);
  const unit = active.unit;
  const priceUnit = unit;
  const parts = [];
  if (volume !== null && price !== null) {
    const amountText = amount !== null ? amount : volume * price;
    parts.push(`约 ${Number(volume.toFixed(2))} ${unit} × ¥${Number(price.toFixed(3))}/${priceUnit} = ¥${Number(amountText.toFixed(2))}`);
  } else if (amount !== null && price !== null && price > 0) {
    parts.push(`¥${amount.toFixed(2)} ÷ ¥${Number(price.toFixed(3))}/${priceUnit} ≈ ${(amount / price).toFixed(2)} ${unit}`);
  } else if (amount !== null && volume !== null && volume > 0) {
    parts.push(`¥${amount.toFixed(2)} ÷ ${Number(volume.toFixed(2))} ${unit} ≈ ¥${(amount / volume).toFixed(3)}/${priceUnit}`);
  }

  const ctx = form._energyCtx && form._energyCtx[active.cat];
  if (ctx && mileage) {
    const candidates = (ctx.list || []).filter(e => e.id !== form._editingId && (e.mileage || 0) > 0 && e.mileage < mileage);
    candidates.sort((a, b) => b.mileage - a.mileage);
    const prev = candidates[0];
    if (prev) {
      const distance = mileage - prev.mileage;
      parts.push(`本次行驶 ${Number(distance.toFixed(1)).toLocaleString('zh-CN')} km`);
      if (volume !== null && volume > 0) {
        parts.push(`百公里${active.cat === 'charge' ? '电耗' : '油耗'} ${(volume / distance * 100).toFixed(2)} ${unit}/100km`);
      }
    } else if (ctx.list && ctx.list.length) {
      parts.push('未找到更早的里程记录，暂无法计算本段消耗');
    } else {
      parts.push('首次记录，下次加油后即可计算本段油耗');
    }
  } else if (!mileage) {
    parts.push('补充里程可计算本次油耗');
  }
  if (parts.length) {
    tip.textContent = parts.join(' · ');
    tip.style.display = 'block';
  }
}

function recalcMaintenance(form) {
  let parts = 0;
  form.querySelectorAll('[data-item-row]').forEach(row => {
    const qty = num(row.querySelector('[name=item_qty]').value) || 0;
    const price = num(row.querySelector('[name=item_price]').value) || 0;
    parts += qty * price;
  });
  const labor = num(form.querySelector('[name=labor_cost]').value) || 0;
  const cost = form.querySelector('[name=cost]');
  if (cost && !form.dataset.costDirty) cost.value = (parts + labor).toFixed(2);
}

/* ---------------- upload ---------------- */
async function handleUpload(input) {
  const wrap = input.closest('[data-uploader]');
  if (!wrap) return;
  const max = Number(wrap.dataset.max || 0);
  const box = wrap.querySelector('[data-photos]');
  const current = box.querySelectorAll('.thumb').length;
  let files = Array.from(input.files || []);
  if (max && current >= max) {
    toast('最多上传 ' + max + ' 张', 'error');
    input.value = '';
    return;
  }
  if (max) files = files.slice(0, max - current);
  input.value = '';
  for (const file of files) {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      if (!res.ok) {
        if (res.status === 401) {
          location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
        }
        let msg = '上传失败';
        try { const j = await res.json(); if (j.detail) msg = j.detail; } catch (e) { /* ignore */ }
        throw new Error(msg);
      }
      const info = await res.json();
      const name = max ? 'photo_url' : 'photo';
      const div = document.createElement('div');
      div.className = 'thumb';
      div.innerHTML = `<img src="${esc(info.url)}" alt=""><button type="button" class="x" data-act="remove-photo">${icon('close')}</button><input type="hidden" name="${name}" value="${esc(info.url)}">`;
      box.appendChild(div);
    } catch (e) {
      toast(e.message, 'error');
    }
  }
}

/* ---------------- plan done sheet ---------------- */
function planDoneSheet(p) {
  openSheet('完成保养 · ' + p.name, `
    <form data-form="plan-done" data-id="${p.id}">
      <div class="notice" style="margin-bottom:14px">${icon('check')}<div>记录本次保养后，计划会以本次日期与里程重新计算下次保养。</div></div>
      <div class="form-grid">
        ${fInput('保养日期', 'date', todayStr(), 'date', 'required')}
        ${fInput('保养里程 (km)', 'mileage', currentVehicle().current_mileage || '', 'number', 'step="0.1"')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">确认完成</button>
      </div>
    </form>`);
}

/* ---------------- submit ---------------- */
async function submitForm(kind, form, opts = {}) {
  const g = formGetter(form);
  const id = form.dataset.id || '';
  const created = {};

  if (kind === 'vehicle') {
    const payload = {
      brand: g('brand'), model: g('model'), year: intOrNull(g('year')),
      plate: g('plate'), vin: g('vin'), purchase_date: g('purchase_date') || null,
      purchase_price: num(g('purchase_price')), purchase_mileage: num(g('purchase_mileage')),
      current_mileage: num(g('current_mileage')), engine: g('engine'), transmission: g('transmission'),
      energy_type: g('energy_type') || 'fuel', insurance_company: g('insurance_company'),
      insurance_no: g('insurance_no'), insurance_start: g('insurance_start') || null,
      insurance_end: g('insurance_end') || null, notes: g('notes'),
      photo_url: (form.querySelector('[name=photo_url]') || {}).value || '',
    };
    if (!payload.brand && !payload.model) throw new Error('请填写品牌或车型');
    const saved = id ? await apiJson('/vehicles/' + id, 'PUT', payload) : await apiJson('/vehicles', 'POST', payload);
    created.id = saved.id;
    if (!id) S.vid = saved.id;
    closeSheet();
    toast(id ? '车辆已更新' : '车辆已创建', 'success');
    await refresh();
    return;
  }

  if (kind === 'expense') {
    const cat = g('category');
    const energy = cat === 'fuel' || cat === 'charge';
    const payload = {
      date: g('date') || todayStr(), category: cat,
      amount: numOrNull(g('amount')), mileage: numOrNull(g('mileage')),
      merchant: g('merchant'), note: g('note'),
      volume: energy ? numOrNull(g('volume')) : null,
      unit_price: energy ? numOrNull(g('unit_price')) : null,
      fuel_grade: cat === 'fuel' ? g('fuel_grade') : '',
      unit: cat === 'charge' ? 'kWh' : (cat === 'fuel' ? 'L' : ''),
    };
    if (!payload.amount && !(payload.volume && payload.unit_price)) throw new Error('请填写金额或数量与单价');
    const rawDate = g('date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) throw new Error('请填写正确的日期，可输入 20261202 或 2026-12-02');
    ['amount', 'mileage', 'volume', 'unit_price'].forEach(name => {
      const raw = g(name);
      if (raw !== '' && numOrNull(raw) === null) throw new Error(name === 'amount' ? '金额填写有误' : '数字填写有误：' + raw);
    });
    if (id) await apiJson('/expenses/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/expenses`, 'POST', payload);
    closeSheet();
    toast('支出已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'maintenance') {
    const items = Array.from(form.querySelectorAll('[data-item-row]')).map(row => ({
      name: row.querySelector('[name=item_name]').value.trim(),
      brand: row.querySelector('[name=item_brand]').value.trim(),
      model_spec: row.querySelector('[name=item_spec]').value.trim(),
      spec: row.querySelector('[name=item_spec]').value.trim(),
      qty: num(row.querySelector('[name=item_qty]').value) || 1,
      unit_price: num(row.querySelector('[name=item_price]').value),
      labor_cost: 0,
      category: '',
    })).filter(i => i.name);
    const photos = Array.from(form.querySelectorAll('[data-uploader] input[name=photo]')).map(i => i.value);
    const payload = {
      date: g('date') || todayStr(), mileage: numOrNull(g('mileage')), shop: g('shop'),
      items, cost: numOrNull(g('cost')), labor_cost: num(g('labor_cost')),
      parts_cost: 0, items_summary: g('items_summary'), note: g('note'), photos,
      condition_before: g('condition_before'), condition_after: g('condition_after'),
    };
    if (id) await apiJson('/maintenance/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/maintenance`, 'POST', payload);
    closeSheet();
    toast('保养记录已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'plan') {
    const payload = {
      name: g('name'), interval_km: numOrNull(g('interval_km')), interval_months: intOrNull(g('interval_months')),
      last_date: g('last_date') || null, last_mileage: numOrNull(g('last_mileage')),
      remind_km: num(g('remind_km')), remind_days: intOrNull(g('remind_days')) || 30,
      enabled: intOrNull(g('enabled')) === 0 ? 0 : 1, note: g('note'),
    };
    if (id) await apiJson('/plans/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/plans`, 'POST', payload);
    closeSheet();
    toast('计划已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'tire') {
    const payload = {
      brand: g('brand'), model: g('model'), spec: g('spec'), position: g('position'),
      quantity: intOrNull(g('quantity')) || 1, price: num(g('price')),
      prod_date: g('prod_date') || null,
      purchase_date: g('purchase_date') || null, install_date: g('install_date') || null,
      install_mileage: numOrNull(g('install_mileage')), replace_km: numOrNull(g('replace_km')),
      life_months: intOrNull(g('life_months')), status: g('status') || 'active', note: g('note'),
    };
    if (id) await apiJson('/tires/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/tires`, 'POST', payload);
    closeSheet();
    toast('轮胎已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'rotation') {
    const payload = { date: g('date') || todayStr(), mileage: numOrNull(g('mileage')), from_pos: g('from_pos'), to_pos: g('to_pos'), note: g('note') };
    await apiJson(`/tires/${id}/rotations`, 'POST', payload);
    closeSheet();
    toast('换位已记录', 'success');
    await refresh();
    return;
  }

  if (kind === 'part') {
    const payload = {
      name: g('name'), brand: g('brand'), spec: g('spec'), price: num(g('price')),
      purchase_date: g('purchase_date') || null, install_date: g('install_date') || null,
      install_mileage: numOrNull(g('install_mileage')), life_months: intOrNull(g('life_months')),
      life_km: numOrNull(g('life_km')), status: g('status') || 'active', note: g('note'),
    };
    if (!payload.name) throw new Error('请填写名称');
    if (id) await apiJson('/parts/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/parts`, 'POST', payload);
    closeSheet();
    toast('易损件已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'fixed') {
    const payload = {
      category: g('category'), name: g('name'), amount: num(g('amount')),
      pay_date: g('pay_date') || null, start_date: g('start_date') || null, end_date: g('end_date') || null,
      renew_date: g('renew_date') || null, cycle_months: intOrNull(g('cycle_months')) || 12,
      remind_days: intOrNull(g('remind_days')) || 30, note: g('note'),
    };
    if (id) await apiJson('/fixed/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/fixed`, 'POST', payload);
    closeSheet();
    toast('固定支出已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'renew') {
    await apiJson(`/fixed/${id}/renew`, 'POST', {
      date: g('date') || todayStr(), cycle_months: intOrNull(g('cycle_months')) || 12, amount: num(g('amount')),
    });
    closeSheet();
    toast('已续费', 'success');
    await refresh();
    return;
  }

  if (kind === 'mileage') {
    const payload = {
      date: g('date') || todayStr(), start_mileage: numOrNull(g('start_mileage')),
      end_mileage: numOrNull(g('end_mileage')), note: g('note'),
    };
    if (!payload.end_mileage) throw new Error('请填写结束里程');
    if (id) await apiJson('/mileage/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/mileage`, 'POST', payload);
    closeSheet();
    toast('里程已记录', 'success');
    await refresh();
    return;
  }

  if (kind === 'reminder') {
    const payload = {
      title: g('title'), due_date: g('due_date') || null, due_mileage: numOrNull(g('due_mileage')),
      remind_days: intOrNull(g('remind_days')) || 7, note: g('note'), done: 0,
    };
    if (!payload.title) throw new Error('请填写标题');
    if (id) await apiJson('/reminders/' + id, 'PUT', payload);
    else await apiJson(`/vehicles/${S.vid}/reminders`, 'POST', payload);
    closeSheet();
    toast('提醒已保存', 'success');
    await refresh();
    return;
  }

  if (kind === 'plan-done') {
    await apiJson(`/plans/${id}/done`, 'POST', { date: g('date') || todayStr(), mileage: numOrNull(g('mileage')) });
    closeSheet();
    toast('已记录本次保养', 'success');
    await refresh();
    return;
  }

  if (kind === 'doc') {
    const vid = form.dataset.vid;
    const fileInput = form.querySelector('input[type=file]');
    if (!fileInput || !fileInput.files.length) throw new Error('请选择文件');
    const fd = new FormData();
    fd.append('file', fileInput.files[0]);
    fd.append('kind', g('kind') || 'other');
    fd.append('name', fileInput.files[0].name);
    await api(`/vehicles/${vid}/docs`, { method: 'POST', body: fd });
    toast('文件已上传', 'success');
    await loadVehicles();
    await vehicleDetailSheet(Number(vid));
    return;
  }

  if (kind === 'settings') {
    const payload = {
      bark_url: g('bark_url'), webhook_url: g('webhook_url'),
      remind_days: g('remind_days') || '30',
      auto_scan: form.querySelector('[name=auto_scan]').checked ? '1' : '0',
    };
    const saved = await apiJson('/settings', 'PUT', payload);
    if (!opts.silent) {
      toast('设置已保存', 'success');
      await route();
    }
    return saved;
  }

  if (kind === 'password') {
    const oldPassword = g('old_password');
    const newPassword = g('new_password');
    if (!oldPassword) throw new Error('请输入原密码');
    if (newPassword.length < 6) throw new Error('新密码至少需要 6 位');
    if (newPassword !== g('confirm_password')) throw new Error('两次输入的新密码不一致');
    await apiJson('/auth/change', 'POST', { old_password: oldPassword, new_password: newPassword });
    toast('密码已更新', 'success');
    await route();
    return;
  }

  throw new Error('未知表单类型');
}

/* ---------------- init ---------------- */
async function boot() {
  try {
    const stored = localStorage.getItem('gk_vid');
    if (stored) S.vid = Number(stored);
  } catch (e) { /* ignore */ }
  try {
    await loadVehicles();
  } catch (e) {
    toast('无法连接服务：' + e.message, 'error');
  }
  try {
    const h = await api('/health');
    S.appVersion = h.version || '';
  } catch (e) { /* ignore */ }
  ensureVid();
  renderShell();
  await route();
}

document.addEventListener('DOMContentLoaded', () => { boot(); });

/* ---------------- delegated events ---------------- */
document.addEventListener('click', async function (e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  if (el.tagName === 'A' || el.tagName === 'BUTTON') e.preventDefault();

  try {
    switch (act) {
      case 'nav':
        S.view = el.dataset.view;
        closeSheet();
        await route();
        break;
      case 'more':
        moreSheet();
        break;
      case 'close-sheet':
        closeSheet();
        break;
      case 'logout': {
        try { await apiJson('/logout', 'POST', {}); } catch (e) { /* ignore */ }
        location.href = '/login';
        break;
      }
      case 'reload':
        await route();
        break;
      case 'add-vehicle':
        vehicleSheet(null);
        break;
      case 'edit-vehicle': {
        const v = await fetchOne('/vehicles/' + id);
        vehicleSheet(v);
        break;
      }
      case 'del-vehicle':
        await deleteRecord('/vehicles/' + id, '确定删除该车辆？其所有支出、保养、零部件与文件记录都会被一并删除，且不可恢复。');
        break;
      case 'vehicle-detail':
        await vehicleDetailSheet(Number(id));
        break;
      case 'del-doc': {
        if (!window.confirm('确定删除该文件？')) return;
        await api('/docs/' + id, { method: 'DELETE' });
        toast('已删除', 'success');
        await vehicleDetailSheet(Number(el.dataset.vid));
        break;
      }
      case 'add-expense':
        await expenseSheet(null);
        break;
      case 'edit-expense': {
        const item = await fetchOne('/expenses/' + id);
        await expenseSheet(item);
        break;
      }
      case 'del-expense':
        await deleteRecord('/expenses/' + id, '确定删除这笔支出？');
        break;
      case 'exp-cat':
        S.exp.category = el.dataset.value || '';
        await route();
        break;
      case 'add-maintenance':
        maintenanceSheet(null);
        break;
      case 'edit-maintenance': {
        const m = await fetchOne('/maintenance/' + id);
        maintenanceSheet(m);
        break;
      }
      case 'del-maintenance':
        await deleteRecord('/maintenance/' + id, '确定删除这条保养记录？');
        break;
      case 'add-plan':
        planSheet(null);
        break;
      case 'edit-plan': {
        const p = await fetchOne('/plans/' + id);
        planSheet(p);
        break;
      }
      case 'del-plan':
        await deleteRecord('/plans/' + id, '确定删除这个保养计划？');
        break;
      case 'plan-done': {
        const p = await fetchOne('/plans/' + id);
        planDoneSheet(p);
        break;
      }
      case 'add-tire':
        tireSheet(null);
        break;
      case 'edit-tire': {
        const t = await fetchOne('/tires/' + id);
        tireSheet(t);
        break;
      }
      case 'del-tire':
        await deleteRecord('/tires/' + id, '确定删除这条轮胎记录？');
        break;
      case 'rotate-tire': {
        const t = await fetchOne('/tires/' + id);
        rotateSheet(t);
        break;
      }
      case 'add-part':
        partSheet(null);
        break;
      case 'edit-part': {
        const p = await fetchOne('/parts/' + id);
        partSheet(p);
        break;
      }
      case 'del-part':
        await deleteRecord('/parts/' + id, '确定删除这条易损件记录？');
        break;
      case 'add-fixed':
        fixedSheet(null);
        break;
      case 'edit-fixed': {
        const f = await fetchOne('/fixed/' + id);
        fixedSheet(f);
        break;
      }
      case 'del-fixed':
        await deleteRecord('/fixed/' + id, '确定删除这项固定支出？');
        break;
      case 'renew-fixed': {
        const f = await fetchOne('/fixed/' + id);
        renewSheet(f);
        break;
      }
      case 'add-mileage':
        mileageSheet(null);
        break;
      case 'edit-mileage': {
        const m = await fetchOne('/mileage/' + id);
        mileageSheet(m);
        break;
      }
      case 'del-mileage':
        await deleteRecord('/mileage/' + id, '确定删除这条里程记录？');
        break;
      case 'add-reminder':
        reminderSheet(null);
        break;
      case 'del-reminder':
        await deleteRecord('/reminders/' + id, '确定删除这条提醒？');
        break;
      case 'toggle-reminder': {
        const done = el.dataset.done === '1' ? 0 : 1;
        const list = await api(`/vehicles/${S.vid}/reminders`);
        const item = list.items.find(r => Number(r.id) === Number(id));
        if (!item) break;
        await apiJson('/reminders/' + id, 'PUT', {
          title: item.title, due_date: item.due_date, due_mileage: item.due_mileage,
          remind_days: item.remind_days, note: item.note, done,
        });
        toast(done ? '已标记完成' : '已恢复待处理', 'success');
        await refresh();
        break;
      }
      case 'parts-tab':
        S.partsTab = el.dataset.value;
        await route();
        break;
      case 'stat-period':
        S.statPeriod = el.dataset.value;
        await route();
        break;
      case 'apply-custom':
        await route();
        break;
      case 'tl-filter':
        S.tlFilter = el.dataset.value || 'all';
        await route();
        break;
      case 'goto-type': {
        const map = { plan: 'maintenance', fixed: 'fixed', insurance: 'vehicles', reminder: 'reminders', tire: 'parts', part: 'parts' };
        S.view = map[el.dataset.type] || 'dashboard';
        await route();
        break;
      }
      case 'add-item': {
        const form = el.closest('form');
        const box = form.querySelector('[data-items]');
        if (box) box.insertAdjacentHTML('beforeend', maintItemRow({}));
        break;
      }
      case 'remove-item': {
        const row = el.closest('[data-item-row]');
        if (row) row.remove();
        break;
      }
      case 'remove-photo': {
        const thumb = el.closest('.thumb');
        if (thumb) thumb.remove();
        break;
      }
      case 'test-notify': {
        const form = el.closest('form[data-form=settings]');
        if (form) {
          const saved = await submitForm('settings', form, { silent: true });
          if (!saved || !(saved.bark_url || saved.webhook_url)) {
            toast('请先填写 Bark 或 Webhook 地址', 'error');
            break;
          }
        }
        const res = await apiJson('/notify/test', 'POST', {});
        if (res.ok) toast('测试通知已发送', 'success');
        else toast('发送失败：' + (res.error || '请检查通知地址'), 'error');
        if (form) await route();
        break;
      }
      case 'scan-notify': {
        const form = el.closest('form[data-form=settings]');
        if (form) await submitForm('settings', form, { silent: true });
        const res = await apiJson('/notify/scan', 'POST', {});
        if (!res.configured) toast('尚未配置 Bark 或 Webhook 通知渠道', 'error');
        else toast(`检查 ${res.events.length} 项，推送 ${res.sent.length} 条`, 'success');
        if (form) await route();
        break;
      }
      case 'backup-now': {
        const res = await apiJson('/backup/run', 'POST', {});
        toast('备份完成：' + res.file, 'success');
        await route();
        break;
      }
      default:
        break;
    }
  } catch (err) {
    console.error(err);
    toast(err.message || '操作失败', 'error');
  }
});

/* change events */
document.addEventListener('change', async function (e) {
  const t = e.target;

  if (t.matches('[data-vehicle-select]')) {
    S.vid = Number(t.value);
    try { localStorage.setItem('gk_vid', String(S.vid)); } catch (err) { /* ignore */ }
    await route();
    return;
  }

  if (t.matches('[data-filter]')) {
    const f = t.dataset.filter;
    if (f === 'exp-start') S.exp.start = t.value;
    else if (f === 'exp-end') S.exp.end = t.value;
    else if (f === 'exp-q') S.exp.q = t.value;
    else if (f === 'exp-sort') S.exp.sort = t.value;
    else if (f === 'maint-q') S.maint.q = t.value;
    else if (f === 'maint-start') S.maint.start = t.value;
    else if (f === 'maint-end') S.maint.end = t.value;
    else if (f === 'stat-start') S.statStart = t.value;
    else if (f === 'stat-end') S.statEnd = t.value;
    await route();
    return;
  }

  if (t.matches('[data-hook="exp-category"]')) {
    const form = t.closest('form');
    if (form) {
      toggleExpenseBlocks(form);
      ['amount', 'volume', 'unit_price'].forEach(name => { delete form.dataset[name + 'Dirty']; });
      applyEnergyDefaults(form, t.value);
      recalcExpense(form);
    }
    return;
  }

  if (t.matches('[data-upload]')) {
    await handleUpload(t);
    return;
  }

  if (t.matches('[data-restore-input]')) {
    const file = t.files && t.files[0];
    if (!file) return;
    if (!window.confirm('确定用该备份覆盖当前全部数据？覆盖前会自动创建一份当前备份。')) { t.value = ''; return; }
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api('/backup/restore', { method: 'POST', body: fd });
      toast('备份已恢复', 'success');
      await loadVehicles();
      ensureVid();
      await route();
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }

  if (t.matches('[data-import-input]')) {
    const file = t.files && t.files[0];
    if (!file) return;
    if (!window.confirm('导入 JSON 会覆盖当前全部数据，确定继续？')) { t.value = ''; return; }
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api('/import/json', { method: 'POST', body: fd });
      toast('数据已导入', 'success');
      await loadVehicles();
      ensureVid();
      await route();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
});

/* input events */
document.addEventListener('input', function (e) {
  const t = e.target;
  const form = t.closest('form[data-form]');
  if (!form) return;
      if (form.dataset.form === 'expense') {
        if (['amount', 'volume', 'unit_price'].indexOf(t.name) !== -1) {
          form.dataset[t.name + 'Dirty'] = '1';
        }
        recalcExpense(form, t.name);
      }
  if (form.dataset.form === 'maintenance') {
    if (t.name === 'cost') form.dataset.costDirty = '1';
    recalcMaintenance(form);
  }
});

/* form submit */
document.addEventListener('submit', async function (e) {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const btn = form.querySelector('button[type=submit]');
  if (btn) { btn.disabled = true; }
  try {
    await submitForm(form.dataset.form, form);
  } catch (err) {
    console.error(err);
    toast(err.message || '保存失败', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
});

/* escape to close */
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && $('#sheetRoot').innerHTML) closeSheet();
});
