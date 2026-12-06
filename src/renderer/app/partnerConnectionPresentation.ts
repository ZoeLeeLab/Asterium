import { isChatGptOAuthReference } from '../../shared/chatGptOAuth';
import type { ApiPartner, Partner } from '../types/domain';

export const partnerSourceLabels: Record<Partner['sourceMode'], string> = {
  local_cli: '本地伙伴', existing_thread: '接回伙伴', api_partner: '直连伙伴',
};

export function directPartnerConnectionLabel(partner: ApiPartner) {
  if (isChatGptOAuthReference(partner.credentialRef ?? '')) return 'ChatGPT · OAuth';
  const providers: Record<ApiPartner['provider'], string> = {
    deepseek: 'DeepSeek', openai: 'OpenAI 兼容', responses: 'Responses', anthropic: 'Anthropic', gemini: 'Gemini', custom: '自定义接口',
  };
  return `${providers[partner.provider]} · ${partner.credentialRef ? 'API Key' : 'API'}`;
}
