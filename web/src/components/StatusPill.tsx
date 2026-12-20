import { Box, Typography } from '@mui/material';
import type { ServiceStatus } from '../types';
import { presentStatus } from '../utils';

interface StatusPillProps {
  status: ServiceStatus | null;
  offline?: boolean;
  compact?: boolean;
}

const skins = {
  running: { bg: '#E2EFE8', fg: '#1D654A', border: '#BBCFC3' },
  pending: { bg: '#F7ECD9', fg: '#81520E', border: '#DECBA7' },
  error: { bg: '#F8E4DF', fg: '#8D2D20', border: '#DCB5AB' },
  idle: { bg: '#ECE9E1', fg: '#58635D', border: '#CDC8BC' },
} as const;

export default function StatusPill({ status, offline = false, compact = false }: StatusPillProps) {
  const meta = presentStatus(status, offline);
  const skin = skins[meta.tone];
  return (
    <Box
      component="span"
      data-status-tone={meta.tone}
      sx={{
        display: 'inline-flex',
        minHeight: compact ? 27 : 30,
        alignItems: 'center',
        gap: 0.9,
        px: compact ? 1.05 : 1.25,
        border: `1px solid ${skin.border}`,
        borderRadius: '5px',
        color: skin.fg,
        bgcolor: skin.bg,
        fontSize: compact ? '0.72rem' : '0.78rem',
        fontWeight: 750,
        lineHeight: 1,
        whiteSpace: 'nowrap',
      }}
    >
      <span className={`tone-dot is-${meta.tone}`} style={{ color: skin.fg }} aria-hidden="true" />
      <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 'inherit' }}>
        {meta.label}
      </Typography>
    </Box>
  );
}
