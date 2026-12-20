import { NavLink } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import PageHeader from '../components/PageHeader';
import { useAppData } from '../state/AppDataContext';

const chapters = [
  {
    number: '01',
    title: '把音箱接进来',
    body: [
      '在「小米音箱」里填好小米 ID。它通常是个人资料页里的那串纯数字，不是手机号，也不是邮箱。',
      '输入小米账号密码，点「识别我的音箱」，从结果里选中家里那台小爱。保存之后，服务才会用它登录并开始监听。',
    ],
  },
  {
    number: '02',
    title: '给回答找个大脑',
    body: [
      '在「DeepSeek 模型」里填入自己的 API Key，先点一次「测试 DeepSeek 连接」。测试通过只代表 Key 和模型可用，还需要点保存才会生效。',
      '默认的 deepseek-chat 响应更快，适合语音来回；如果换成推理模型，等待时间通常会明显变长。费用按你的 DeepSeek 账户实际用量结算。',
    ],
  },
  {
    number: '03',
    title: '开口问，等它说',
    body: [
      '先说“小爱同学”把音箱叫醒，再说一句包含唤醒词的话，例如“请给我讲一个关于月亮的睡前故事”。',
      '小米云端可能先回一句；服务识别到新问题后，把 DeepSeek 的回答交给音箱播报。整个来回通常要几秒，回答播完前别急着追问。',
    ],
  },
];

export default function GuidePage() {
  const { config } = useAppData();
  const triggers = config?.deepseek.triggerKeywords ?? [];

  return (
    <>
      <PageHeader
        index="07"
        section="使用"
        title="使用说明"
        description="不用记技术名词。这一页只讲三件事：怎么接、怎么问，以及没反应时先看哪里。"
      />

      <Box className="guide-lead">
        <Box>
          <Typography className="guide-lead-kicker">先记住这一句</Typography>
          <Typography component="p" className="serif-note guide-lead-title">
            “小爱同学，<span>请</span>帮我……”
          </Typography>
          <Typography className="guide-lead-copy">
            前半句唤醒音箱，后半句里要带上你在「对话与播报」设置的唤醒词。DeepSeek 不会替代小爱原有的一切，它只在你把话递给它时接手回答。
          </Typography>
        </Box>
        <Box className="guide-trigger-card">
          <Typography className="guide-trigger-label">当前生效的唤醒词</Typography>
          {triggers.length ? (
            <Stack direction="row" sx={{ gap: 0.8, flexWrap: 'wrap' }}>
              {triggers.map((item) => (
                <Chip key={item} label={item} size="small" className="trigger-chip" />
              ))}
            </Stack>
          ) : (
            <Typography sx={{ mt: 1.2, color: '#8A3A22', fontSize: '0.85rem', lineHeight: 1.7 }}>
              目前留空了：每条新对话都可能被交给 DeepSeek，原厂语音指令也可能被接走。
            </Typography>
          )}
          <Button component={NavLink} to="/settings/behavior" size="small" endIcon={<ArrowForwardRounded />} sx={{ mt: 1.7 }}>
            修改唤醒词
          </Button>
        </Box>
      </Box>

      <Box className="guide-chapters">
        {chapters.map((chapter) => (
          <Paper component="section" variant="outlined" key={chapter.number} className="guide-chapter">
            <Box className="guide-chapter-number">{chapter.number}</Box>
            <Box>
              <Typography component="h2" className="guide-chapter-title">
                {chapter.title}
              </Typography>
              {chapter.body.map((paragraph) => (
                <Typography key={paragraph} className="guide-chapter-body">
                  {paragraph}
                </Typography>
              ))}
            </Box>
          </Paper>
        ))}
      </Box>

      <Box className="guide-columns">
        <Box>
          <Typography className="guide-subhead">常见问题</Typography>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">为什么小爱先自己回答了一句？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                这是正常现象。小米的云端语音服务会先回应，服务随后读取到这次新提问，再把 DeepSeek 生成的回答送到音箱。你可能先听到一句原厂回应，隔几秒后才是更完整的答案。
              </Typography>
            </AccordionDetails>
          </Accordion>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">说完了，却一直没有后续回答？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                先在「运行总览」确认服务是不是绿色的“运行中”，再去「运行日志」看最近一次提问有没有被识别。如果日志里出现 DeepSeek 错误，先检查 Key、模型名和 NAS 是否能访问外网；如果是“没有触发”，就让说的话包含当前唤醒词；如果是小米登录失败，重新获取 PassToken。
              </Typography>
            </AccordionDetails>
          </Accordion>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">小米登录总是失败，或者提示需要验证？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                账号密码登录有时会触发小米的安全验证。在电脑浏览器登录 account.xiaomi.com，打开开发者工具的网络请求，找到 cookie 里的 passToken，改用 PassToken 登录。凭据失效后需要重新获取；不要把密码或 PassToken 发给别人。连续失败时先停一停，避免触发更长时间的限制。
              </Typography>
            </AccordionDetails>
          </Accordion>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">回答太长、太慢，或者还没说完就停了？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                到「对话与播报」把系统提示词写得更口语、更简短，或降低“最长播报”的字数。语音播报不适合 Markdown、列表和代码；让回答自然成句，听感会更好。推理模型本身更慢，赶时间可以换回 deepseek-chat。
              </Typography>
            </AccordionDetails>
          </Accordion>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">它会不会影响小爱控制灯光、设闹钟？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                只要一句话里包含任一唤醒词，就会被交给 DeepSeek，原厂流程可能不会执行。默认的“请”“你”很常见，接走原厂指令的概率也更高。如果更看重智能家居控制，建议改成更明确的短语，例如把它当作专门的提问入口；如果唤醒词留空，每条新对话都会被接走，影响会更大。
              </Typography>
            </AccordionDetails>
          </Accordion>
          <Accordion disableGutters elevation={0} className="faq-item">
            <AccordionSummary expandIcon={<ExpandMoreRounded />}>
              <Typography className="faq-question">我的账号、Key 和对话会被发到哪里？</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography className="faq-answer">
                管理页、配置、对话缓存和日志都运行在你的飞牛 NAS 上。凭据保存在 NAS 的 Docker 数据卷配置文件里，文件权限限制为 600，不会通过配置接口原样返回；它不是额外加密的保险箱，请保护好 NAS 管理员账号，也不要公开数据卷或备份。服务需要向小米云端登录并读取对话，提问和最近的上下文会直接发给 DeepSeek 或你设置的 API 地址。
              </Typography>
            </AccordionDetails>
          </Accordion>
        </Box>

        <Box className="guide-aside">
          <Box className="guide-aside-card">
            <Typography className="guide-subhead" sx={{ mt: 0 }}>
              边界与来源
            </Typography>
            <Typography className="guide-small-copy">
              这不是小米或 DeepSeek 的官方产品，而是由社区的小米协议库驱动的自托管服务。它不刷机、不改硬件，也不在小爱音箱本地运行；小米云端或固件变化后，登录或监听可能失效，需要更新服务。
            </Typography>
            <Alert severity="info" sx={{ mt: 2, bgcolor: 'rgba(255,255,255,0.45)' }}>
              建议在路由器里给 NAS 固定局域网地址，并定期备份 NAS 数据；此服务没有对公网暴露的默认配置。
            </Alert>
          </Box>
          <Box className="guide-aside-card is-links">
            <Typography className="guide-subhead" sx={{ mt: 0 }}>
              相关入口
            </Typography>
            <Button component={NavLink} to="/logs" endIcon={<ArrowForwardRounded />}>
              去运行日志找线索
            </Button>
            <Button
              component="a"
              href="https://account.xiaomi.com"
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNewRounded />}
            >
              小米账号网页
            </Button>
            <Button
              component="a"
              href="https://platform.deepseek.com/api_keys"
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNewRounded />}
            >
              DeepSeek API Keys
            </Button>
          </Box>
        </Box>
      </Box>
    </>
  );
}
