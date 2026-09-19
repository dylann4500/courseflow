export type VoiceCallVariables = Record<string, string>;

export type ScheduleVoiceCallInput = {
  deliveryId: string;
  to: string;
  scheduledAt: Date;
  variables: VoiceCallVariables;
  metadata: Record<string, string>;
};

export type ScheduledVoiceCall = {
  provider: string;
  providerEventId: string;
};

export type VoiceCallProvider = {
  name: string;
  schedule(input: ScheduleVoiceCallInput): Promise<ScheduledVoiceCall>;
};

type TelnyxScheduledEventResponse = {
  scheduled_event_id?: string;
  data?: { scheduled_event_id?: string };
  errors?: Array<{ detail?: string; title?: string }>;
  detail?: string | Array<{ msg?: string }>;
};

function telnyxSettings() {
  const apiKey = process.env.TELNYX_API_KEY?.trim();
  const assistantId = process.env.TELNYX_ASSISTANT_ID?.trim();
  const from = process.env.TELNYX_FROM_NUMBER?.trim();
  if (!apiKey || !assistantId || !from) return null;
  if (!/^[A-Za-z0-9_-]{8,}$/.test(assistantId) || !/^\+[1-9]\d{7,14}$/.test(from)) {
    throw new Error('Telnyx voice reminder environment variables are invalid.');
  }
  return { apiKey, assistantId, from };
}

export function createTelnyxVoiceProvider(request: typeof fetch = fetch): VoiceCallProvider | null {
  const configured = telnyxSettings();
  if (!configured) return null;
  return {
    name: 'telnyx',
    async schedule(input) {
      const response = await request(
        `https://api.telnyx.com/v2/ai/assistants/${encodeURIComponent(configured.assistantId)}/scheduled_events`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${configured.apiKey}`,
            'content-type': 'application/json',
            'idempotency-key': `courseflow-${input.deliveryId}`,
          },
          body: JSON.stringify({
            telnyx_conversation_channel: 'phone_call',
            telnyx_end_user_target: input.to,
            telnyx_agent_target: configured.from,
            scheduled_at_fixed_datetime: input.scheduledAt.toISOString(),
            dynamic_variables: input.variables,
            conversation_metadata: input.metadata,
            max_retries_client_errors: 0,
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      const result = await response.json().catch(() => ({})) as TelnyxScheduledEventResponse;
      const providerEventId = result.scheduled_event_id ?? result.data?.scheduled_event_id;
      if (!response.ok || !providerEventId) {
        const validation = Array.isArray(result.detail)
          ? result.detail.map(item => item.msg).filter(Boolean).join('; ')
          : result.detail;
        const detail = result.errors?.map(error => error.detail || error.title).filter(Boolean).join('; ') || validation;
        throw new Error(detail || `Telnyx returned ${response.status}.`);
      }
      return { provider: 'telnyx', providerEventId };
    },
  };
}
