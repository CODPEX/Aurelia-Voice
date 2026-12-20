import { Box, Button, TextField, Typography } from '@mui/material';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import GraphicEqRounded from '@mui/icons-material/GraphicEqRounded';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import SettingsDock from '../components/SettingsDock';
import { useAppData } from '../state/AppDataContext';
import { DEFAULT_SYSTEM_PROMPT } from '../utils';

function previewTriggers(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export default function BehaviorSettingsPage() {
  const { draft, updateDeepSeek, fieldErrors, clearFieldError } = useAppData();
  if (!draft) return null;

  const deepseek = draft.deepseek;
  const triggers = previewTriggers(deepseek.triggerKeywords);

  function patch<K extends keyof typeof deepseek>(key: K, value: (typeof deepseek)[K]) {
    updateDeepSeek({ [key]: value });
    clearFieldError(`deepseek.${key}`);
  }

  return (
    <>
      <PageHeader
        index="06"
        section="接入配置"
        title="对话与播报"
        description="同一套 DeepSeek，说话的样子可以慢慢调。这里改的是它该怎么回答、什么话交给它，以及播报留多长。"
      />

      <Box className="behavior-layout">
        <Box className="behavior-main">
          <SectionPanel
            eyebrow="STYLE / 回答风格"
            title="系统提示词"
            description="这段要求会放在每次请求的最前面。写你在客厅里希望听到的回答方式，不用写成代码。"
            action={
              <Button
                size="small"
                variant="text"
                startIcon={<RestartAltRounded />}
                disabled={deepseek.systemPrompt === DEFAULT_SYSTEM_PROMPT}
                onClick={() => patch('systemPrompt', DEFAULT_SYSTEM_PROMPT)}
              >
                恢复默认
              </Button>
            }
          >
            <TextField
              fullWidth
              id="behavior-system-prompt"
              name="systemPrompt"
              multiline
              minRows={10}
              maxRows={22}
              value={deepseek.systemPrompt}
              onChange={(event) => patch('systemPrompt', event.target.value)}
              placeholder="例如：你是家里的语音助手，请用自然、简短的口语回答……"
              error={Boolean(fieldErrors['deepseek.systemPrompt']) || deepseek.systemPrompt.length > 6000}
              helperText={
                fieldErrors['deepseek.systemPrompt'] ||
                `回答会直接转成语音，建议少用列表、符号和 Markdown。当前 ${deepseek.systemPrompt.length} / 6000 字。`
              }
              sx={{ '& textarea': { lineHeight: 1.85, fontSize: '0.92rem' } }}
            />
          </SectionPanel>

          <SectionPanel
            eyebrow="TRIGGER / 什么时候接话"
            title="唤醒词"
            description="只要新的一句话里包含任意一个唤醒词，服务就会把它交给 DeepSeek。"
          >
            <TextField
              fullWidth
              id="behavior-triggers"
              name="triggerKeywords"
              label="唤醒词，多个用逗号分隔"
              placeholder="请，你"
              value={deepseek.triggerKeywords}
              onChange={(event) => patch('triggerKeywords', event.target.value)}
              error={Boolean(fieldErrors['deepseek.triggerKeywords'])}
              helperText={
                fieldErrors['deepseek.triggerKeywords'] ||
                '最多 20 个，每个不超过 32 字。逗号可用中文或英文；留空表示接管所有新对话。'
              }
              slotProps={{
                input: {
                  startAdornment: (
                    <span className="field-glyph" style={{ marginRight: 10 }}>
                      “ ”
                    </span>
                  ),
                },
              }}
            />

            <Box className="trigger-preview">
              <Typography className="field-label">按当前输入，会这样判断</Typography>
              {triggers.length > 0 ? (
                <>
                  <Box className="trigger-preview-chips">
                    {triggers.map((item, index) => (
                      <span key={item} className="trigger-preview-chip">
                        <small>{String(index + 1).padStart(2, '0')}</small>
                        {item}
                      </span>
                    ))}
                  </Box>
                  <Typography className="field-hint">
                    例如“小爱同学，{triggers[0]}……”会触发；如果一句智慧家居指令也带了“{triggers[0]}”，它同样会被接走。
                  </Typography>
                </>
              ) : (
                <Typography sx={{ mt: 1.1, color: '#8A3A22', fontSize: '0.84rem', lineHeight: 1.7 }}>
                  当前没有唤醒词：所有新对话都可能进入 DeepSeek，闹钟、音乐、智能家居等原厂语音指令也可能被影响。更建议填一个明确的短语。
                </Typography>
              )}
            </Box>
          </SectionPanel>

          <SectionPanel
            eyebrow="RHYTHM / 记忆与时长"
            title="聊多远，说多久"
            description="数值越大会带上更多上下文，也会让请求更慢；按家里实际聊天的节奏调就好。"
          >
            <Box className="form-grid two">
              <TextField
                fullWidth
                id="behavior-history-rounds"
                name="historyRounds"
                type="number"
                label="上下文记忆轮数"
                value={deepseek.historyRounds}
                onChange={(event) => patch('historyRounds', event.target.value)}
                error={Boolean(fieldErrors['deepseek.historyRounds'])}
                helperText={fieldErrors['deepseek.historyRounds'] || '可填 0–20 的整数。0 表示每句话独立回答，不带上文。'}
                slotProps={{ htmlInput: { min: 0, max: 20, step: 1, inputMode: 'numeric' } }}
              />
              <TextField
                fullWidth
                id="behavior-max-reply"
                name="maxReplyChars"
                type="number"
                label="最长播报字数"
                value={deepseek.maxReplyChars}
                onChange={(event) => patch('maxReplyChars', event.target.value)}
                error={Boolean(fieldErrors['deepseek.maxReplyChars'])}
                helperText={fieldErrors['deepseek.maxReplyChars'] || '可填 80–2000 的整数。回答太长时，会在播报前被收短。'}
                slotProps={{ htmlInput: { min: 80, max: 2000, step: 10, inputMode: 'numeric' } }}
              />
            </Box>
          </SectionPanel>

          <SettingsDock />
        </Box>

        <Box className="behavior-aside">
          <Box className="voice-bench-card">
            <Box className="voice-bench-mark">
              <GraphicEqRounded />
            </Box>
            <Typography className="aside-card-kicker" sx={{ color: '#D1B59E' }}>
              VOICE NOTE / 语音小抄
            </Typography>
            <Typography className="serif-note voice-bench-title">写在纸上很长的话，从音箱里说出来往往会显得太满。</Typography>
            <Box className="voice-bench-rule">
              <span>少用</span>
              <p>Markdown、编号列表、括号动作、表情符号、网址和长代码。</p>
            </Box>
            <Box className="voice-bench-rule">
              <span>多用</span>
              <p>完整的短句、先给结论、口语连接词，比如“可以先试试……”。</p>
            </Box>
            <Box className="voice-bench-rule">
              <span>记住</span>
              <p>你写的是给模型的约束，不是对每次回答逐字写好的稿子。</p>
            </Box>
          </Box>

          <Box className="aside-summary-card">
            <Typography className="aside-card-kicker">保存后的节奏</Typography>
            <Box className="aside-summary-row">
              <span>唤醒</span>
              <strong>{triggers.length ? `包含 ${triggers.slice(0, 3).join(' / ')}${triggers.length > 3 ? ' 等' : ''}` : '每条新对话'}</strong>
            </Box>
            <Box className="aside-summary-row">
              <span>带上文</span>
              <strong>
                {/^\d+$/.test(deepseek.historyRounds) && Number(deepseek.historyRounds) > 0
                  ? `最近 ${deepseek.historyRounds} 轮`
                  : deepseek.historyRounds === '0'
                    ? '不带上文'
                    : '待填写有效数字'}
              </strong>
            </Box>
            <Box className="aside-summary-row">
              <span>播报上限</span>
              <strong>{/^\d+$/.test(deepseek.maxReplyChars) ? `${deepseek.maxReplyChars} 字` : '待填写有效数字'}</strong>
            </Box>
          </Box>
        </Box>
      </Box>
    </>
  );
}
