import { useState } from 'react';
import { Settings, Save, RotateCcw, Store, Palette } from 'lucide-react';
import { useData, store } from '@/data/store';
import { applyTheme, THEME_PRESETS } from '@/data/theme';
import { useToast } from '@/components/ui/Toast';
import { PageHeader } from '@/components/ui/Common';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
import type { StoreSettings } from '@/types';

export function AdminSettings() {
  const data = useData();
  const toast = useToast();
  const [form, setForm] = useState<StoreSettings | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  if (!data) return null;
  const f = form || data.settings;
  const set = <K extends keyof StoreSettings>(k: K, v: StoreSettings[K]) => setForm({ ...f, [k]: v });

  const save = () => { store.setSettings(f); setForm(null); toast.show('تم حفظ الإعدادات', 'success'); };
  const reset = () => { store.resetData(); setForm(null); toast.show('تمت إعادة البيانات الأصلية', 'success'); };

  return (
    <>
      <PageHeader title="إعدادات المتجر" subtitle="خصّص هوية المتجر ومعلومات التواصل والشحن" actions={<button className="btn btn-primary" onClick={save}><Save size={16} /> حفظ التغييرات</button>} />
      <div style={{ display: 'grid', gap: 18, maxWidth: 900 }}>
        <div className="card card-pad">
          <h3 className="row" style={{ fontSize: 17, marginBottom: 18 }}><Store size={19} color="var(--plum-600)" /> هوية المتجر</h3>
          <div className="grid-2">
            <div className="field"><label>اسم المتجر (عربي)</label><input className="input" value={f.storeNameAr} onChange={(e) => set('storeNameAr', e.target.value)} /></div>
            <div className="field"><label>اسم المتجر (إنجليزي)</label><input className="input" value={f.storeNameEn} onChange={(e) => set('storeNameEn', e.target.value)} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>الشعار / الوصف القصير</label><input className="input" value={f.taglineAr} onChange={(e) => set('taglineAr', e.target.value)} /></div>
          </div>
        </div>
        <div className="card card-pad">
          <h3 className="row" style={{ fontSize: 17, marginBottom: 18 }}><Settings size={19} color="var(--plum-600)" /> معلومات التواصل</h3>
          <div className="grid-2">
            <div className="field"><label>رقم الهاتف</label><input className="input" dir="ltr" value={f.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} /></div>
            <div className="field"><label>البريد الإلكتروني</label><input className="input" dir="ltr" value={f.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} /></div>
            <div className="field"><label>إنستغرام</label><input className="input" dir="ltr" value={f.instagram} onChange={(e) => set('instagram', e.target.value)} /></div>
            <div className="field"><label>واتساب</label><input className="input" dir="ltr" value={f.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>العنوان</label><input className="input" value={f.addressAr} onChange={(e) => set('addressAr', e.target.value)} /></div>
          </div>
        </div>
        <div className="card card-pad">
          <h3 style={{ fontSize: 17, marginBottom: 18 }}>الشحن والعملة</h3>
          <p className="muted" style={{ fontSize: 13, marginBottom: 14, lineHeight: 1.8 }}>
            أسعار البيع والطلبات تُعرض دائماً بالليرة السورية (ل.س) ولا تتغير مع سعر الصرف.
            تكلفة الشراء تُدخل بالدولار (USD) وتُحوَّل للعرض في لوحة التحكم فقط، بناءً على سعر الصرف المرجعي أدناه.
          </p>
          <div className="grid-3">
            <div className="field"><label>سعر الصرف المرجعي (ل.س / دولار)</label><input className="input" type="number" min={1} dir="ltr" value={f.exchangeRate} onChange={(e) => set('exchangeRate', Math.max(1, Math.round(Number(e.target.value)) || 1))} /><small className="muted" style={{ fontSize: 11 }}>يُحدَّث يدوياً كلما تغيّر سعر الدولار</small></div>
            <div className="field"><label>رسوم الشحن الافتراضية (ل.س)</label><input className="input" type="number" min={0} dir="ltr" value={f.defaultShippingFee} onChange={(e) => set('defaultShippingFee', Math.round(Number(e.target.value)))} /></div>
            <div className="field"><label>شحن مجاني فوق (ل.س)</label><input className="input" type="number" min={0} dir="ltr" value={f.freeShippingOver} onChange={(e) => set('freeShippingOver', Math.round(Number(e.target.value)))} /></div>
          </div>
        </div>
        <div className="card card-pad">
          <h3 className="row" style={{ fontSize: 17, marginBottom: 8 }}><Palette size={19} color="var(--plum-600)" /> لون المتجر الأساسي</h3>
          <p className="muted" style={{ fontSize: 13, marginBottom: 14, lineHeight: 1.8 }}>
            اختر اللون الأساسي للمتجر؛ تُشتقّ منه درجات الأزرار والعناوين والخلفيات تلقائياً وتُطبَّق على كل الصفحات.
          </p>
          <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
            {THEME_PRESETS.map((p) => (
              <button
                key={p.hex}
                type="button"
                onClick={() => { set('themeColor', p.hex); applyTheme(p.hex); }}
                className={`theme-swatch ${f.themeColor.toLowerCase() === p.hex.toLowerCase() ? 'is-active' : ''}`}
                title={p.nameAr}
                aria-label={p.nameAr}
                aria-pressed={f.themeColor.toLowerCase() === p.hex.toLowerCase()}
              >
                <span style={{ background: p.hex }} />
                <small>{p.nameAr}</small>
              </button>
            ))}
          </div>
          <div className="grid-2">
            <div className="field">
              <label>لون مخصص</label>
              <div className="row" style={{ gap: 10 }}>
                <input
                  className="input"
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(f.themeColor) ? f.themeColor : '#7c1d4f'}
                  onChange={(e) => { set('themeColor', e.target.value); applyTheme(e.target.value); }}
                  style={{ width: 64, height: 42, padding: 3 }}
                  aria-label="اختر لوناً مخصصاً"
                />
                <input className="input" dir="ltr" value={f.themeColor} onChange={(e) => { set('themeColor', e.target.value); applyTheme(e.target.value); }} placeholder="#7c1d4f" />
              </div>
            </div>
            <div className="field">
              <label>معاينة</label>
              <div className="row" style={{ gap: 8 }}>
                <span className="theme-preview-btn">زر رئيسي</span>
                <span className="theme-preview-chip">شريحة</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginTop: 10 }}
            onClick={() => { set('themeColor', '#7c1d4f'); applyTheme('#7c1d4f'); }}
          >
            استعادة اللون الافتراضي
          </button>
        </div>
        <div className="card card-pad">
          <h3 style={{ fontSize: 17, marginBottom: 14 }}>الإعلانات (تظهر في أعلى المتجر)</h3>
          {f.announcementsAr.map((a, i) => (
            <div key={i} className="row" style={{ gap: 8, marginBottom: 8 }}><input className="input" value={a} onChange={(e) => set('announcementsAr', f.announcementsAr.map((x, j) => j === i ? e.target.value : x))} /><button className="btn-icon" onClick={() => set('announcementsAr', f.announcementsAr.filter((_, j) => j !== i))}>×</button></div>
          ))}
          <button className="btn btn-outline btn-sm" onClick={() => set('announcementsAr', [...f.announcementsAr, 'إعلان جديد'])}>+ إضافة إعلان</button>
        </div>
        <div className="card card-pad" style={{ borderColor: 'var(--danger)' }}>
          <h3 className="row" style={{ fontSize: 17, marginBottom: 8, color: 'var(--danger)' }}><RotateCcw size={19} /> إعادة ضبط البيانات</h3>
          <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>إعادة كل المنتجات والفئات والطلبات والمستخدمين إلى البيانات الأصلية. سيتم حذف كل التعديلات.</p>
          <button className="btn btn-danger" onClick={() => setResetOpen(true)}>إعادة البيانات الأصلية</button>
        </div>
      </div>
      <ConfirmActionModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="إعادة ضبط البيانات"
        confirmLabel="اسحب لإعادة الضبط"
        description="سيتم حذف كل المنتجات والفئات والطلبات والمستخدمين المضافين وإعادة البيانات الأصلية. هذا الإجراء نهائي ولا يمكن التراجع عنه، وسيصل إلى كل الأجهزة المتصلة."
        onConfirm={reset}
      />
    </>
  );
}
