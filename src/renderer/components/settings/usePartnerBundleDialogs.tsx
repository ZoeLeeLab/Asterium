import { useRef, useState } from 'react';
import type { PartnerProfileSnapshot } from '../../../shared/contracts/profiles';
import type { PartnerBundleExportPreview, PartnerBundleImportPreview } from '../../../shared/partnerBundle';
import { Modal } from '../ui/Modal';

type BundleDialog =
  | { kind: 'export'; partnerId: string; preview: PartnerBundleExportPreview; skills: string[] }
  | { kind: 'import'; preview: PartnerBundleImportPreview };

export function usePartnerBundleDialogs(
  partnerNames: string[],
  onRestored: (profile: PartnerProfileSnapshot) => void,
) {
  const api = window.asteriumAgents?.partnerBundle;
  const [dialog, setDialog] = useState<BundleDialog>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function run(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (cause) {
      setError(bundleError(cause));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function openExport(partnerId: string) {
    if (!api) return;
    void run(async () => {
      const preview = await api.prepareExport(partnerId);
      setDialog({ kind: 'export', partnerId, preview, skills: [] });
    });
  }

  function openImport() {
    if (!api) return;
    void run(async () => {
      const preview = await api.chooseImport();
      if (preview) setDialog({ kind: 'import', preview });
    });
  }

  function close() {
    if (working.current) return;
    if (dialog?.kind === 'import') void api?.cancelImport(dialog.preview.id).catch(() => undefined);
    setDialog(undefined);
    setError('');
  }

  function confirm() {
    if (!dialog || !api) return;
    void run(async () => {
      if (dialog.kind === 'export') {
        if (await api.export(dialog.partnerId, dialog.skills)) {
          setDialog(undefined);
          setNotice('伙伴资料包已导出。');
        }
      } else {
        const restored = await api.confirmImport(dialog.preview.id);
        setDialog(undefined);
        onRestored(restored);
        setNotice(dialog.preview.existingPartnerId ? '已打开此前导入的伙伴。' : '伙伴资料已恢复。请选择连接后开始聊天。');
      }
    });
  }

  const panel = dialog && <Modal title={dialog.kind === 'export' ? '导出伙伴资料包' : '导入伙伴资料包'} onClose={close}>
    <div className="modal-body">
      {dialog.kind === 'export' ? <>
        <p><strong>{dialog.preview.name}</strong></p>
        <p>包含已保存的人设{dialog.preview.hasAvatar ? '、头像' : ''}{dialog.preview.memoryManaged ? '和 ' + dialog.preview.memoryCount + ' 条记忆' : '。这个伙伴的记忆由原宿主管理'}。</p>
        {dialog.preview.skills.length > 0 && <fieldset className="form-section">
          <legend>附带技能</legend>
          {dialog.preview.skills.map(skill => <label key={skill.id} className="mcp-partner">
            <input type="checkbox" disabled={busy || !skill.available} checked={dialog.skills.includes(skill.id)} onChange={event => {
              const checked = event.target.checked;
              setDialog(current => current?.kind === 'export' ? {
                ...current,
                skills: checked ? [...current.skills, skill.id] : current.skills.filter(id => id !== skill.id),
              } : current);
            }} />
            <span>{skill.name}{!skill.available ? ' · 找不到技能包' : !skill.enabled ? ' · 已停用' : ''}</span>
          </label>)}
        </fieldset>}
      </> : <>
        <div className="mcp-partner">
          {dialog.preview.identity.avatarDataUrl && <img width={40} height={40} src={dialog.preview.identity.avatarDataUrl} alt="伙伴头像" />}
          <strong>{dialog.preview.identity.displayName}</strong>
        </div>
        <p>{dialog.preview.memoryCount} 条记忆 · {dialog.preview.skills.length} 个技能</p>
        {dialog.preview.skills.length > 0 && <ul>{dialog.preview.skills.map((skill, index) => <li key={index}>{skill.name}{skill.enabled ? '' : ' · 已停用'}</li>)}</ul>}
        {dialog.preview.existingPartnerId ? <p>这份资料包之前已经导入。继续会打开已有的伙伴。</p>
          : partnerNames.includes(dialog.preview.identity.displayName) ? <p>已有同名伙伴。继续会创建一个新伙伴，保留原来的资料。</p>
            : <p>将恢复为待连接的 API 伙伴。技能脚本权限需要重新确认。</p>}
      </>}
      {error && <p data-feedback="error" className="form-error" role="alert">{error}</p>}
    </div>
    <footer className="modal-footer">
      <button className="secondary-button" type="button" disabled={busy} onClick={close}>取消</button>
      <button className="primary-button" type="button" disabled={busy} onClick={confirm}>
        {busy ? '处理中…' : dialog.kind === 'export' ? '保存 ZIP' : dialog.preview.existingPartnerId ? '打开伙伴' : '恢复伙伴'}
      </button>
    </footer>
  </Modal>;

  return { enabled: Boolean(api), busy, openExport, openImport, panel, notice, error: dialog ? '' : error };
}

function bundleError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('PARTNER_BUNDLE_VERSION') || message.includes('MEMORY_BACKUP_VERSION_UNSUPPORTED')) return '此资料包需要新版星丛。';
  if (message.includes('PARTNER_BUNDLE_LIMIT') || message.includes('MEMORY_BACKUP_TOO_LARGE')) return '资料包超过支持的大小或文件数量。';
  if (message.includes('PARTNER_BUNDLE_SKILL_UNAVAILABLE') || message.includes('PARTNER_BUNDLE_SKILLS_CHANGED')) return '选中的技能已移动或无法读取，请重新打开导出窗口检查。';
  if (message.includes('PARTNER_BUNDLE_SKILL_CAPACITY')) return '本机技能数量已达上限，暂时无法恢复这些技能。';
  if (message.includes('PARTNER_BUNDLE_PREVIEW_EXPIRED')) return '预览已失效，请重新选择资料包。';
  if (message.includes('PARTNER_BUNDLE_PARTNER_REMOVED')) return '这份资料包对应的伙伴已经移除。原资料仍在本机。';
  if (message.includes('PARTNER_BUNDLE_INVALID') || message.includes('MEMORY_BACKUP_INVALID')) return '资料包损坏，或格式有误。';
  if (message.includes('PROFILE_DATA_ACCESS_DENIED') || message.includes('PARTNER_BUNDLE_EXTENSION')) return '请选择星丛资料目录外的 ZIP 文件位置。';
  return '未能处理伙伴资料包，请检查文件或保存位置后重试。';
}
