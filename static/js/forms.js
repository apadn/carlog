'use strict';
/* ==========================================================================
   车库管家 · 弹层与表单
   ========================================================================== */

function openSheet(title, html, opts = {}) {
  const root = $('#sheetRoot');
  if (!root) return;
  root.innerHTML = `<div class="sheet-backdrop" data-act="close-sheet"></div>
    <div class="sheet ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn" data-act="close-sheet" aria-label="关闭">${icon('close')}</button></div>
      <div class="sheet-body">${html}</div>
    </div>`;
  document.body.style.overflow = 'hidden';
  relaxNativeValidation(root);
  if (typeof enhanceDateInputs === 'function') enhanceDateInputs(root);
  const expForm = root.querySelector('form[data-form="expense"]');
  if (expForm && typeof toggleExpenseBlocks === 'function') toggleExpenseBlocks(expForm);
  const first = root.querySelector('.sheet-body input:not([type=hidden]):not([type=file]), .sheet-body select, .sheet-body textarea');
  if (first && window.innerWidth > 640) setTimeout(() => first.focus(), 60);
}

function closeSheet() {
  const root = $('#sheetRoot');
  if (root) root.innerHTML = '';
  document.body.style.overflow = '';
}

/* ---------------- fields ---------------- */
function fInput(label, name, value = '', type = 'text', extra = '') {
  return `<label class="field"><span>${esc(label)}</span><input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
}
function fSelect(label, name, options, value, extra = '') {
  return `<label class="field"><span>${esc(label)}</span><select name="${name}" ${extra}>${options.map(o => {
    const val = Array.isArray(o) ? o[0] : o;
    const lab = Array.isArray(o) ? o[1] : o;
    return `<option value="${esc(val)}" ${String(val) === String(value) ? 'selected' : ''}>${esc(lab)}</option>`;
  }).join('')}</select></label>`;
}
function fTextarea(label, name, value = '', extra = '') {
  return `<label class="field span2"><span>${esc(label)}</span><textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;
}
function fPhotoUploader(url = '', single = true) {
  return `<div class="field span2" data-uploader data-max="${single ? 1 : 0}">
    <span>${single ? '车辆照片' : '照片'}</span>
    <div class="thumbs" data-photos>
      ${url ? `<div class="thumb"><img src="${esc(url)}" alt=""><button type="button" class="x" data-act="remove-photo">${icon('close')}</button><input type="hidden" name="photo_url" value="${esc(url)}"></div>` : ''}
    </div>
    <label class="upload-box">${icon('camera', 'sm')} ${single ? '上传车辆照片' : '添加照片（可多选）'}
      <input type="file" accept="image/*" ${single ? '' : 'multiple'} data-upload>
    </label>
  </div>`;
}

/* ---------------- vehicles ---------------- */
function vehicleSheet(v) {
  const isEdit = !!v;
  const d = v || {};
  openSheet(isEdit ? '编辑车辆' : '添加车辆', `
    <form data-form="vehicle" data-id="${d.id || ''}">
      <div class="form-section">基本信息</div>
      <div class="form-grid">
        ${fInput('品牌', 'brand', d.brand || '', 'text', 'required placeholder="如 特斯拉"')}
        ${fInput('车型', 'model', d.model || '', 'text', 'required placeholder="如 Model 3"')}
        ${fInput('年款', 'year', d.year || '', 'number', 'placeholder="2024"')}
        ${fInput('车牌号', 'plate', d.plate || '', 'text', 'placeholder="粤B·12345"')}
        ${fSelect('能源类型', 'energy_type', [['fuel', '燃油'], ['electric', '纯电'], ['phev', '插电混动']], d.energy_type || 'fuel')}
        ${fInput('VIN 车架号', 'vin', d.vin || '', 'text', 'maxlength="17"')}
        ${fInput('发动机', 'engine', d.engine || '', 'text', 'placeholder="如 2.0T / 前永磁同步"')}
        ${fInput('变速箱', 'transmission', d.transmission || '', 'text', 'placeholder="如 8AT / 单速"')}
      </div>

      <div class="form-section">购买与里程</div>
      <div class="form-grid">
        ${fInput('购买日期', 'purchase_date', d.purchase_date || '', 'date')}
        ${fInput('购车价格 (¥)', 'purchase_price', d.purchase_price || '', 'number', 'step="0.01"')}
        ${fInput('购车时里程 (km)', 'purchase_mileage', d.purchase_mileage || '', 'number', 'step="0.1"')}
        ${fInput('当前里程 (km)', 'current_mileage', d.current_mileage || '', 'number', 'step="0.1"')}
      </div>

      <div class="form-section">保险信息</div>
      <div class="form-grid">
        ${fInput('保险公司', 'insurance_company', d.insurance_company || '')}
        ${fInput('保单号', 'insurance_no', d.insurance_no || '')}
        ${fInput('保险开始', 'insurance_start', d.insurance_start || '', 'date')}
        ${fInput('保险到期', 'insurance_end', d.insurance_end || '', 'date')}
      </div>

      <div class="form-section">其他</div>
      <div class="form-grid">
        ${fPhotoUploader(d.photo_url || '')}
        ${fTextarea('备注', 'notes', d.notes || '')}
      </div>

      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">${isEdit ? '保存修改' : '创建车辆'}</button>
      </div>
    </form>`, { wide: true });
}

async function vehicleDetailSheet(vid) {
  const v = await api('/vehicles/' + vid);
  const rows = [
    ['品牌车型', `${v.brand} ${v.model}`],
    ['年款', v.year || '—'],
    ['车牌号', v.plate || '未上牌'],
    ['VIN', v.vin || '—'],
    ['发动机', v.engine || '—'],
    ['变速箱', v.transmission || '—'],
    ['购车日期', v.purchase_date || '—'],
    ['购车价格', v.purchase_price ? money(v.purchase_price) : '—'],
    ['购车里程', v.purchase_mileage ? bigNum(v.purchase_mileage) + ' km' : '—'],
    ['当前里程', bigNum(v.current_mileage) + ' km'],
    ['保险公司', v.insurance_company || '—'],
    ['保单号', v.insurance_no || '—'],
    ['保险期间', v.insurance_start || v.insurance_end ? `${v.insurance_start || '—'} → ${v.insurance_end || '—'}` : '—'],
  ].map(r => `<div><div class="k">${esc(r[0])}</div><div class="v">${esc(r[1])}</div></div>`).join('');

  openSheet(`${v.brand} ${v.model}`, `
    <div class="row" style="align-items:flex-start;gap:14px;margin-bottom:16px">
      <div class="hero-photo" style="width:120px;height:80px;background:var(--gray-soft);border-color:var(--line)">
        ${v.photo_url ? `<img src="${esc(v.photo_url)}" alt="">` : `<div class="ph" style="color:var(--muted)">${icon('car', 'lg')}</div>`}
      </div>
      <div class="grow">
        <div class="tiny muted">${esc(v.plate || '未上牌')} · ${v.energy_type === 'electric' ? '纯电' : (v.energy_type === 'phev' ? '插混' : '燃油')}</div>
        <div style="font-size:22px;font-weight:650;letter-spacing:-.02em">${bigNum(v.current_mileage)} km</div>
        <div class="tiny muted">累计养车 ${money(v.summary.running_cost)} · 每公里油电 ${(v.summary.distance || 0) > 0 ? '¥' + (v.summary.cost_per_km || 0).toFixed(2) : '—'}</div>
      </div>
      <button class="btn sm" data-act="edit-vehicle" data-id="${v.id}">编辑</button>
    </div>
    <div class="kv">${rows}</div>
    ${v.notes ? `<div class="tiny muted" style="margin-top:12px">备注：${esc(v.notes)}</div>` : ''}

    <div class="form-section">行驶证与文件</div>
    <div class="card" style="box-shadow:none">
      <div class="list">
        ${v.docs.length ? v.docs.map(doc => `<div class="list-row">
          <div class="cat-icon">${icon('doc')}</div>
          <div class="grow"><div class="t">${esc(doc.name)}</div><div class="d">${doc.kind === 'license' ? '行驶证' : (doc.kind === 'insurance' ? '保险单' : '其他文件')}</div></div>
          <a class="btn sm" href="${esc(doc.url)}" target="_blank" rel="noopener">查看</a>
          <button class="icon-btn danger" data-act="del-doc" data-id="${doc.id}" data-vid="${v.id}">${icon('trash', 'sm')}</button>
        </div>`).join('') : `<div class="list-row"><div class="grow"><div class="d">还没有上传文件</div></div></div>`}
      </div>
    </div>

    <form data-form="doc" data-vid="${v.id}" style="margin-top:12px">
      <div class="row wrap" style="gap:8px">
        <select name="kind" style="max-width:130px">
          <option value="license">行驶证</option>
          <option value="insurance">保险单</option>
          <option value="other">其他文件</option>
        </select>
        <label class="btn" style="flex:1">${icon('upload', 'sm')} 选择文件<input type="file" accept="image/*,application/pdf" style="display:none"></label>
        <button class="btn primary" type="submit">上传</button>
      </div>
    </form>

    <div class="form-actions">
      <button type="button" class="btn danger" data-act="del-vehicle" data-id="${v.id}">删除车辆</button>
      <span class="spacer"></span>
      <button type="button" class="btn" data-act="close-sheet">关闭</button>
    </div>`, { wide: true });
}

/* ---------------- expense ---------------- */
async function expenseSheet(e) {
  const isEdit = !!e;
  const d = e || {};
  const vehicle = currentVehicle();
  const defaultCat = d.category || (vehicle && vehicle.energy_type === 'electric' ? 'charge' : 'fuel');
  const cat = defaultCat;
  const ctx = { fuel: { list: [], last: null }, charge: { list: [], last: null } };
  try {
    const pairs = await Promise.all([
      api(`/vehicles/${S.vid}/energy?category=fuel&limit=100`),
      api(`/vehicles/${S.vid}/energy?category=charge&limit=100`),
    ]);
    ctx.fuel = { list: pairs[0].items || [], last: pairs[0].last };
    ctx.charge = { list: pairs[1].items || [], last: pairs[1].last };
  } catch (err) { /* 无网络时仍允许记录 */ }
  const meta = ctx[cat].last;
  // 编辑时只回填本条记录自身的值，不要借用上一条记录的油价/标号，否则一保存就把别人的数据写进来
  const priceVal = !isEdit && (d.unit_price === undefined || d.unit_price === null || d.unit_price === '')
    ? (meta ? (meta.unit_price || '') : '')
    : (d.unit_price === undefined || d.unit_price === null ? '' : d.unit_price);
  const gradeVal = d.fuel_grade || (!isEdit && meta ? (meta.fuel_grade || '') : '') || '92#';
  const volumeVal = d.volume !== undefined && d.volume !== null && d.category === cat ? d.volume : '';
  const mileageHint = meta && meta.mileage
    ? '上次 ' + Number(meta.mileage).toLocaleString('zh-CN') + ' km'
    : '用于计算单次油耗，自动更新当前里程';

  openSheet(isEdit ? '编辑支出' : '记一笔', `
    <form data-form="expense" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('日期', 'date', d.date || todayStr(), 'date', 'required')}
        ${fSelect('类别', 'category', EXP_CATS.map(c => [c.key, c.label]), cat, 'data-hook="exp-category"')}
        ${fInput('金额 (¥)', 'amount', d.amount || '', 'number', 'step="0.01" placeholder="留空则按数量×单价自动计算"')}
        ${fInput('里程 (km)', 'mileage', d.mileage || '', 'number', 'step="0.1" placeholder="' + esc(mileageHint) + '"')}
      </div>

      <div data-block="fuel" class="${cat === 'fuel' ? '' : 'hidden'}">
        <div class="form-section">加油明细</div>
        <div class="form-grid">
          ${fInput('加油量 (L)', 'volume', d.category === 'fuel' ? volumeVal : '', 'number', 'step="0.01" placeholder="如 40"')}
          ${fInput('油价 (¥/L)', 'unit_price', d.category === 'fuel' ? priceVal : (meta && cat === 'fuel' ? priceVal : ''), 'number', 'step="0.001" placeholder="如 7.5"')}
          ${fSelect('汽油标号', 'fuel_grade', FUEL_GRADES, d.category === 'fuel' ? gradeVal : gradeVal)}
        </div>
        <div class="energy-tip" data-energy-tip></div>
        <div class="tiny muted" style="margin-top:6px">金额、油价、加油量任意填两项会自动补齐第三项；填写里程后可计算本次油耗。</div>
      </div>

      <div data-block="charge" class="${cat === 'charge' ? '' : 'hidden'}">
        <div class="form-section">充电明细</div>
        <div class="form-grid">
          ${fInput('充电量 (kWh)', 'volume', d.category === 'charge' ? volumeVal : '', 'number', 'step="0.01" placeholder="如 40"')}
          ${fInput('电价 (¥/kWh)', 'unit_price', d.category === 'charge' ? priceVal : (meta && cat === 'charge' ? priceVal : ''), 'number', 'step="0.001" placeholder="如 1.2"')}
        </div>
        <div class="energy-tip" data-energy-tip></div>
        <div class="tiny muted" style="margin-top:6px">金额、电价、充电量任意填两项会自动补齐第三项；填写里程后可计算本次电耗。</div>
      </div>

      <div class="form-section">其他</div>
      <div class="form-grid">
        ${fInput('商家 / 加油站', 'merchant', d.merchant || '')}
        ${fInput('备注', 'note', d.note || '')}
      </div>

      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);

  const form = $('#sheetRoot form[data-form="expense"]');
  if (form) {
    form._energyCtx = ctx;
    form._editingId = d.id || null;
    ['amount', 'volume', 'unit_price'].forEach(name => { delete form.dataset[name + 'Dirty']; });
    if (typeof recalcExpense === 'function') recalcExpense(form);
    if (typeof updateExpensePreview === 'function') updateExpensePreview(form);
  }
}

/* ---------------- maintenance ---------------- */
function maintItemRow(it) {
  const d = it || {};
  return `<div class="item-row" data-item-row>
    <input name="item_name" list="partPresets" placeholder="项目" value="${esc(d.name || '')}">
    <input name="item_brand" placeholder="品牌" value="${esc(d.brand || '')}">
    <input name="item_spec" placeholder="型号 / 规格" value="${esc(d.model_spec || d.spec || '')}">
    <input name="item_qty" type="number" step="0.1" min="0" placeholder="数量" value="${esc(d.qty || 1)}">
    <input name="item_price" type="number" step="0.01" min="0" placeholder="单价" value="${esc(d.unit_price || '')}">
    <button type="button" class="icon-btn danger" data-act="remove-item">${icon('close', 'sm')}</button>
  </div>`;
}

function maintenanceSheet(m) {
  const isEdit = !!m;
  const d = m || {};
  const items = (d.items && d.items.length) ? d.items : [{}];
  const photos = d.photos || [];
  openSheet(isEdit ? '编辑保养记录' : '添加保养记录', `
    <form data-form="maintenance" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('日期', 'date', d.date || todayStr(), 'date', 'required')}
        ${fInput('当时里程 (km)', 'mileage', d.mileage || '', 'number', 'step="0.1"')}
        ${fInput('维修门店', 'shop', d.shop || '')}
        ${fInput('工时费 (¥)', 'labor_cost', d.labor_cost || '', 'number', 'step="0.01" data-calc="labor"')}
        ${fInput('总费用 (¥)', 'cost', d.cost || '', 'number', 'step="0.01" data-calc="cost" placeholder="留空自动合计"')}
        ${fInput('项目摘要', 'items_summary', d.items_summary || '', 'text', 'placeholder="留空自动生成"')}
      </div>

      <div class="form-section">配件与项目</div>
      <div data-items style="display:flex;flex-direction:column;gap:8px">
        ${items.map(maintItemRow).join('')}
      </div>
      <button type="button" class="btn sm" data-act="add-item" style="margin-top:8px">${icon('plus', 'sm')} 添加项目</button>
      <datalist id="partPresets">${PART_PRESETS.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>

      <div class="form-section">车况与照片</div>
      <div class="form-grid">
        ${fTextarea('维修前车况', 'condition_before', d.condition_before || '')}
        ${fTextarea('维修后车况', 'condition_after', d.condition_after || '')}
        <div class="field span2" data-uploader data-max="0">
          <span>保养照片</span>
          <div class="thumbs" data-photos>
            ${photos.map(p => `<div class="thumb"><img src="${esc(p)}" alt=""><button type="button" class="x" data-act="remove-photo">${icon('close')}</button><input type="hidden" name="photo" value="${esc(p)}"></div>`).join('')}
          </div>
          <label class="upload-box">${icon('camera', 'sm')} 添加照片（可多选）
            <input type="file" accept="image/*" multiple data-upload>
          </label>
        </div>
        ${fTextarea('备注', 'note', d.note || '')}
      </div>

      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`, { wide: true });
}

/* ---------------- plan ---------------- */
function planSheet(p) {
  const d = p || {};
  openSheet(p ? '编辑保养计划' : '添加保养计划', `
    <form data-form="plan" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('项目名称', 'name', d.name || '', 'text', 'required list="planPresets" placeholder="如 机油机滤"')}
        ${fInput('里程周期 (km)', 'interval_km', d.interval_km || '', 'number', 'step="100"')}
        ${fInput('时间周期 (月)', 'interval_months', d.interval_months || '', 'number')}
        ${fInput('上次保养日期', 'last_date', d.last_date || '', 'date')}
        ${fInput('上次保养里程 (km)', 'last_mileage', d.last_mileage || '', 'number', 'step="0.1"')}
        ${fInput('提前提醒里程 (km)', 'remind_km', d.remind_km || 500, 'number')}
        ${fInput('提前提醒天数', 'remind_days', d.remind_days || 30, 'number')}
        ${fSelect('状态', 'enabled', [[1, '启用'], [0, '停用']], d.enabled === 0 ? 0 : 1)}
      </div>
      <datalist id="planPresets">${PART_PRESETS.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

/* ---------------- tire / part ---------------- */
function tireSheet(t) {
  const d = t || {};
  openSheet(t ? '编辑轮胎' : '添加轮胎', `
    <form data-form="tire" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('品牌', 'brand', d.brand || '', 'text', 'placeholder="如 米其林"')}
        ${fInput('型号', 'model', d.model || '', 'text', 'placeholder="如 浩悦4"')}
        ${fInput('规格', 'spec', d.spec || '', 'text', 'placeholder="如 235/45 R18"')}
        <label class="field"><span>生产日期</span>
          <input type="date" name="prod_date" value="${esc(d.prod_date || '')}">
          <span class="hint">胎侧 DOT 后四位，前两位是周、后两位是年，如 2324 即 2024 年第 23 周。</span></label>
        ${fSelect('安装位置', 'position', TIRE_POS, d.position || '左前')}
        ${fInput('数量', 'quantity', d.quantity || 1, 'number')}
        ${fInput('购买价格 (¥)', 'price', d.price || '', 'number', 'step="0.01"')}
        ${fInput('购买日期', 'purchase_date', d.purchase_date || '', 'date')}
        ${fInput('安装日期', 'install_date', d.install_date || '', 'date')}
        ${fInput('安装里程 (km)', 'install_mileage', d.install_mileage || '', 'number', 'step="0.1"')}
        ${fInput('更换周期 (km)', 'replace_km', d.replace_km || '', 'number', 'step="1000" placeholder="如 60000"')}
        ${fInput('使用年限 (月)', 'life_months', d.life_months || '', 'number', 'placeholder="如 60"')}
        ${fSelect('状态', 'status', [['active', '使用中'], ['retired', '已更换']], d.status || 'active')}
        ${fTextarea('备注', 'note', d.note || '')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

function rotateSheet(t) {
  openSheet('轮胎换位 · ' + (t.position || ''), `
    <form data-form="rotation" data-id="${t.id}">
      <div class="form-grid">
        ${fInput('日期', 'date', todayStr(), 'date', 'required')}
        ${fInput('里程 (km)', 'mileage', currentVehicle().current_mileage || '', 'number', 'step="0.1"')}
        ${fSelect('原位置', 'from_pos', TIRE_POS, t.position || '左前')}
        ${fSelect('新位置', 'to_pos', TIRE_POS, t.position === '左前' ? '右前' : '左前')}
        ${fTextarea('备注', 'note', '')}
      </div>
      ${t.rotations && t.rotations.length ? `<div class="form-section">历史换位</div><div class="card flush list">${t.rotations.map(r => `<div class="list-row"><div class="grow"><div class="t">${esc(r.date)}</div><div class="d">${esc(r.from_pos || '—')} → ${esc(r.to_pos || '—')}${r.note ? ' · ' + esc(r.note) : ''}</div></div></div>`).join('')}</div>` : ''}
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">记录换位</button>
      </div>
    </form>`);
}

function partSheet(p) {
  const d = p || {};
  openSheet(p ? '编辑易损件' : '添加易损件', `
    <form data-form="part" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('名称', 'name', d.name || '', 'text', 'required list="partList" placeholder="如 电瓶 / 雨刮器"')}
        ${fInput('品牌', 'brand', d.brand || '')}
        ${fInput('规格型号', 'spec', d.spec || '')}
        ${fInput('价格 (¥)', 'price', d.price || '', 'number', 'step="0.01"')}
        ${fInput('购买日期', 'purchase_date', d.purchase_date || '', 'date')}
        ${fInput('安装日期', 'install_date', d.install_date || '', 'date')}
        ${fInput('安装里程 (km)', 'install_mileage', d.install_mileage || '', 'number', 'step="0.1"')}
        ${fInput('寿命 (月)', 'life_months', d.life_months || '', 'number')}
        ${fInput('寿命 (km)', 'life_km', d.life_km || '', 'number', 'step="1000"')}
        ${fSelect('状态', 'status', [['active', '使用中'], ['retired', '已更换']], d.status || 'active')}
        ${fTextarea('备注', 'note', d.note || '')}
      </div>
      <datalist id="partList">${PART_PRESETS.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

/* ---------------- fixed / mileage / reminder ---------------- */
function fixedSheet(f) {
  const d = f || {};
  openSheet(f ? '编辑固定支出' : '添加固定支出', `
    <form data-form="fixed" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fSelect('类别', 'category', FIXED_CATS.map(c => [c.key, c.label]), d.category || 'compulsory')}
        ${fInput('名称', 'name', d.name || '', 'text', 'placeholder="如 平安交强险"')}
        ${fInput('金额 (¥)', 'amount', d.amount || '', 'number', 'step="0.01" required')}
        ${fInput('缴费日期', 'pay_date', d.pay_date || todayStr(), 'date')}
        ${fInput('生效日期', 'start_date', d.start_date || '', 'date')}
        ${fInput('到期日期', 'end_date', d.end_date || '', 'date')}
        ${fInput('续费日期', 'renew_date', d.renew_date || '', 'date')}
        ${fInput('续费周期 (月)', 'cycle_months', d.cycle_months || 12, 'number')}
        ${fInput('提前提醒 (天)', 'remind_days', d.remind_days || 30, 'number')}
        ${fTextarea('备注', 'note', d.note || '')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

function renewSheet(f) {
  openSheet('续费 · ' + (f.name || fixedOf(f.category).label), `
    <form data-form="renew" data-id="${f.id}">
      <div class="notice" style="margin-bottom:14px">${icon('refresh')}<div>按续费周期顺延有效期，并记录本次缴费。</div></div>
      <div class="form-grid">
        ${fInput('缴费日期', 'date', todayStr(), 'date')}
        ${fInput('续费周期 (月)', 'cycle_months', f.cycle_months || 12, 'number')}
        ${fInput('本次金额 (¥)', 'amount', f.amount || '', 'number', 'step="0.01"')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">确认续费</button>
      </div>
    </form>`);
}

function mileageSheet(m) {
  const d = m || {};
  openSheet(m ? '编辑里程' : '记录里程', `
    <form data-form="mileage" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('日期', 'date', d.date || todayStr(), 'date', 'required')}
        ${fInput('起始里程 (km)', 'start_mileage', d.start_mileage || '', 'number', 'step="0.1"')}
        ${fInput('结束里程 (km)', 'end_mileage', d.end_mileage || currentVehicle().current_mileage || '', 'number', 'step="0.1" required')}
        ${fTextarea('备注', 'note', d.note || '')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

function reminderSheet(r) {
  const d = r || {};
  openSheet(r ? '编辑提醒' : '添加提醒', `
    <form data-form="reminder" data-id="${d.id || ''}">
      <div class="form-grid">
        ${fInput('标题', 'title', d.title || '', 'text', 'required placeholder="如 年检到期"')}
        ${fInput('提醒日期', 'due_date', d.due_date || '', 'date')}
        ${fInput('提醒里程 (km)', 'due_mileage', d.due_mileage || '', 'number', 'step="0.1"')}
        ${fInput('提前提醒 (天)', 'remind_days', d.remind_days || 7, 'number')}
        ${fTextarea('备注', 'note', d.note || '')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn" data-act="close-sheet">取消</button>
        <button class="btn primary" type="submit">保存</button>
      </div>
    </form>`);
}

/* ---------------- more menu ---------------- */
function moreSheet() {
  const items = [
    ['vehicles', '车辆档案', 'car', '多车辆与证件文件'],
    ['parts', '轮胎零部件', 'tire', '换位与寿命追踪'],
    ['fixed', '固定支出', 'shield', '保险 / 税费 / 年检'],
    ['mileage', '里程记录', 'gauge', '趋势与历史'],
    ['timeline', '车辆时间线', 'clock', '完整用车轨迹'],
    ['reminders', '提醒事项', 'bell', '到期与自定义待办'],
    ['settings', '设置', 'sliders', '通知与数据备份'],
  ];
  openSheet('更多功能', `<div class="grid g2">${items.map(it => `<button class="item-card" style="text-align:left;cursor:pointer;display:flex;gap:12px;align-items:center" data-act="nav" data-view="${it[0]}">
    <div class="cat-icon blue">${icon(it[2])}</div>
    <div><div class="t" style="font-weight:600">${it[1]}</div><div class="tiny muted">${it[3]}</div></div>
  </button>`).join('')}</div>`);
}
