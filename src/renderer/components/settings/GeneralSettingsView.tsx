import { SwitchInput } from '../ui/SwitchInput';
import { Settings2 } from 'lucide-react';
import { useGeneralSettings } from '../../app/useGeneralSettings';
import { WINDOWS_SCREENSHOT_SHORTCUT } from '../../../shared/generalSettings';
import { APP_VERSION } from '../../../shared/appRelease';
import { StorageSettingsView } from './StorageSettingsView';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useState } from 'react';

export function GeneralSettingsView() {
  const { settings, startupSupported, loading, saving, error, update, reload, available } = useGeneralSettings();
  const disabled = loading || saving || !available;
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const preview = async () => {
    setPreviewBusy(true); setPreviewError('');
    try { await window.asteriumGeneralSettings?.previewNotification?.(); }
    catch { setPreviewError('提醒预览未能打开，请重试。'); }
    finally { setPreviewBusy(false); }
  };
  return <>
    <header className="settings-heading general-settings-heading"><div><span><Settings2 size={24} /></span><div><h1>通用</h1><p>设置星丛的启动、消息发送与通知方式。修改会自动保存。</p></div></div><small role="status">{loading ? '正在读取…' : saving ? '正在保存…' : available && !error ? '已保存' : ''}</small></header>
    <div className="general-settings">
      <div className="general-settings-grid">
      <StorageSettingsView />
      {error && <div role="alert">{error}<button type="button" className="secondary-button" onClick={() => void reload()}>重新读取</button></div>}
      {!loading && !available && !error && <p role="status">桌面设置暂不可用，请在星丛桌面应用中打开。</p>}
      <section className="general-settings-card"><h2>启动与关闭</h2>
        <label className="general-settings-row"><span><strong>开启自启动</strong><small>{startupSupported ? '登录 Windows 时自动打开星丛。' : '自启动仅在支持的 Windows 打包应用中可用。'}</small></span><SwitchInput checked={settings.launchAtLogin} disabled={disabled || !startupSupported} onChange={e => void update({ launchAtLogin: e.target.checked })} /></label>
        <div className="general-settings-row"><span><strong>关闭主窗口时</strong><small>托盘运行时，任务和自动化会继续执行。</small></span><SegmentedControl label="关闭主窗口时" value={settings.closeAction} disabled={disabled} options={[{ value: 'tray', label: '最小化到托盘' }, { value: 'quit', label: '彻底退出' }]} onChange={closeAction => void update({ closeAction })} /></div>
      </section>
      <section className="general-settings-card"><h2>消息发送</h2>
        <div className="general-settings-row"><span><strong>发送快捷键</strong><small>适用于单聊和群聊，Shift+Enter 始终换行。</small></span><SegmentedControl label="发送快捷键" value={settings.sendShortcut} disabled={disabled} options={[{ value: 'enter', label: 'Enter 发送' }, { value: 'ctrl_enter', label: 'Ctrl+Enter 发送' }]} onChange={sendShortcut => void update({ sendShortcut })} /></div>
        <div className="general-settings-row">
          <span><strong>截图快捷键</strong><small>在星丛窗口内打开 Windows 截图工具。截好后在单聊输入框按 Ctrl+V 粘贴。</small></span>
          <kbd className="general-settings-shortcut">{WINDOWS_SCREENSHOT_SHORTCUT}</kbd>
        </div>
      </section>
      <section className="general-settings-card"><h2>桌面提醒</h2>
        <p>星丛处于后台、最小化或收进托盘时提醒。点击可回到对应对话或任务。</p>
        <div className="general-settings-row">
          <span><strong>提醒方式</strong><small>{settings.notificationPresentation === 'card' ? '桌面卡片由星丛独立显示，跟随当前主题。' : '系统通知由 Windows 管理，可在通知中心查看。'}</small></span>
          <SegmentedControl label="提醒方式" value={settings.notificationPresentation} options={[{ value: 'card', label: '桌面卡片' }, { value: 'system', label: '系统通知' }]} disabled={disabled} onChange={notificationPresentation => void update({ notificationPresentation })} />
        </div>
        {([{ key: 'completed', label: '任务完成' }, { key: 'approval', label: '等待审批' }, { key: 'automationFailed', label: '自动化失败' }] as const).map(({ key, label }) => <label className="general-settings-row" key={key}><span><strong>{label}</strong></span><SwitchInput checked={settings.notifications[key]} disabled={disabled} onChange={e => void update({ notifications: { [key]: e.target.checked } })} /></label>)}
        <div className="general-settings-preview"><button className="secondary-button" type="button" disabled={disabled || previewBusy || !window.asteriumGeneralSettings?.previewNotification} onClick={() => void preview()}>{previewBusy ? '正在预览…' : '预览提醒'}</button>{previewError && <span role="alert">{previewError}</span>}</div>
      </section>
      <section className="general-settings-card"><h2>本地工具沙箱</h2><p>作用于 API 伙伴的命令、Skill 脚本、MCP stdio，以及 MCP 管理页的本地测试连接。切换会结束受影响的本地任务与连接，需重新发起操作。</p>
        <label className="general-settings-row"><span><strong>启用沙箱</strong><small>Full 始终使用 Native。管理员启动的星丛无法使用沙箱；不可用时会明确报错。</small></span><SwitchInput checked={settings.sandboxEnabled} disabled={disabled} onChange={e => void update({ sandboxEnabled: e.target.checked })} /></label>
        <label className="general-settings-row"><span><strong>允许沙箱进程联网</strong><small>不影响网页工具、HTTP MCP、模型连接或 Native 进程。</small></span><SwitchInput checked={settings.sandboxAllowNetwork} disabled={disabled || !settings.sandboxEnabled} onChange={e => void update({ sandboxAllowNetwork: e.target.checked })} /></label>
      </section>
      <section className="general-settings-card"><h2>语言</h2><label className="general-settings-row"><span><strong>界面语言</strong><small>目前支持简体中文。</small></span><select aria-label="界面语言" value="zh-CN" disabled><option value="zh-CN">简体中文</option></select></label></section>
      <section className="general-settings-card"><h2>更新</h2><p>当前版本：{APP_VERSION} · Beta</p><a className="text-button" href="#/settings?section=about">前往关于页查看更新与设置</a></section>
      </div>
    </div>
  </>;
}
