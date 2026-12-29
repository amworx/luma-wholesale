import { useEffect, useState } from 'react';
import { Pencil, ShieldCheck, Users, ShoppingBag, Check } from 'lucide-react';
import { useData, useSession } from '@/data/store';
import { useProfiles, refreshProfiles, updateCustomerProfile } from '@/data/auth';
import { useToast } from '@/components/ui/Toast';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/Common';
import type { Role, AccountStatus } from '@/types';
import type { User } from '@/types';

const roleLabels: Record<Role, string> = { admin: 'مدير النظام', sales: 'فريق المبيعات', customer: 'عميل' };
const roleBadge: Record<Role, string> = { admin: 'badge-plum', sales: 'badge-info', customer: 'badge-neutral' };

export function AdminUsers() {
  const data = useData();
  const session = useSession();
  const profiles = useProfiles();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<User | null>(null);

  useEffect(() => { void refreshProfiles(); }, []);

  if (!data) return null;

  const edit = (u: User) => { setForm({ ...u }); setOpen(true); };

  const save = async () => {
    if (!form) return;
    const res = await updateCustomerProfile(form.id, {
      accountStatus: form.accountStatus,
      customerGroupId: form.customerGroupId,
      active: form.active,
    });
    if (!res.ok) { toast.show(res.error || 'تعذّر الحفظ', 'error'); return; }
    await refreshProfiles();
    toast.show('تم حفظ بيانات المستخدم', 'success');
    setOpen(false);
  };

  return (
    <>
      <PageHeader
        title="المستخدمون والصلاحيات"
        subtitle="حسابات العملاء تُنشأ عبر التسجيل. موافقة حسابات الجملة وتعديل مجموعة السعر من هنا. الأدوار تُدار من لوحة Supabase فقط."
      />
      <div className="card"><div className="table-wrap"><table className="tbl">
        <thead><tr><th>المستخدم</th><th>البريد</th><th>الصلاحية</th><th>الحالة</th><th>تاريخ الانضمام</th><th>إجراءات</th></tr></thead>
        <tbody>{profiles.map((u) => (
          <tr key={u.id}>
            <td><div className="row" style={{ gap: 10 }}><div style={{ width: 36, height: 36, borderRadius: 10, background: u.avatarColor, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800 }}>{u.name.charAt(0)}</div><div><div style={{ fontWeight: 700 }}>{u.name || '—'}</div>{u.id === session?.userId && <span className="badge badge-success" style={{ fontSize: 9 }}>أنت</span>}</div></div></td>
            <td dir="ltr" style={{ textAlign: 'right', fontSize: 12 }}>{u.email}</td>
            <td><span className={`badge ${roleBadge[u.role]}`}>{u.role === 'admin' ? <ShieldCheck size={12} /> : u.role === 'sales' ? <Users size={12} /> : <ShoppingBag size={12} />} {roleLabels[u.role]}</span></td>
            <td><span className={`badge ${u.active ? 'badge-success' : 'badge-danger'}`}>{u.active ? 'نشط' : 'معطّل'}</span>{u.role === 'customer' && <div style={{ marginTop: 4 }}><span className={`badge ${u.accountStatus === 'active' ? 'badge-success' : 'badge-warning'}`} style={{ fontSize: 9 }}>{u.accountStatus === 'active' ? 'جملة موافق عليه' : u.accountStatus === 'pending' ? 'قيد المراجعة' : u.accountStatus === 'suspended' ? 'موقوف' : 'مرفوض'}</span></div>}</td>
            <td className="muted" style={{ fontSize: 12 }}>{new Date(u.createdAt).toLocaleDateString('ar-SA')}</td>
            <td><button className="btn-icon" onClick={() => edit(u)} aria-label="تعديل"><Pencil size={16} /></button></td>
          </tr>
        ))}</tbody>
      </table></div></div>

      <Modal open={open} onClose={() => setOpen(false)} title="تعديل المستخدم"
        footer={<><button className="btn btn-outline" onClick={() => setOpen(false)}>إلغاء</button><button className="btn btn-primary" onClick={save}><Check size={16} /> حفظ</button></>}>
        {form && <div style={{ display: 'grid', gap: 16 }}>
          <div className="grid-2">
            <div className="field"><label>الاسم</label><input className="input" value={form.name} readOnly /></div>
            <div className="field"><label>البريد الإلكتروني</label><input className="input" type="email" dir="ltr" value={form.email} readOnly /></div>
          </div>
          <div className="field"><label>الصلاحية</label><input className="input" value={roleLabels[form.role]} readOnly /><small className="muted" style={{ fontSize: 11 }}>تُدار الأدوار من لوحة Supabase فقط ولا يمكن تغييرها من التطبيق.</small></div>
          {form.role === 'customer' && (
            <>
              <div className="grid-2">
                <div className="field"><label>حالة حساب الجملة</label><select className="select" value={form.accountStatus} onChange={(e) => setForm({ ...form, accountStatus: e.target.value as AccountStatus })}>
                  <option value="pending">قيد المراجعة</option><option value="active">موافق عليه</option><option value="suspended">موقوف</option><option value="rejected">مرفوض</option>
                </select></div>
                <div className="field"><label>مجموعة العملاء (السعر)</label><select className="select" value={form.customerGroupId || ''} onChange={(e) => setForm({ ...form, customerGroupId: e.target.value || null })}>
                  <option value="">بدون مجموعة</option>{data.customerGroups.filter((g) => g.active).map((g) => <option key={g.id} value={g.id}>{g.nameAr}</option>)}
                </select></div>
              </div>
              <div className="field"><label>اسم الجهة / الشركة</label><input className="input" value={form.companyName} readOnly /></div>
            </>
          )}
          <label className="row" style={{ fontSize: 13, gap: 8 }}><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} style={{ accentColor: 'var(--plum-700)' }} /> حساب نشط</label>
        </div>}
      </Modal>
    </>
  );
}
