import { Box, Typography } from '@mui/material';
import GraphicEqRounded from '@mui/icons-material/GraphicEqRounded';

interface BrandMarkProps {
  inverse?: boolean;
  compact?: boolean;
}

export default function BrandMark({ inverse = false, compact = false }: BrandMarkProps) {
  const main = inverse ? '#FFF8EB' : '#172622';
  const sub = inverse ? '#9DB1A8' : '#68756F';
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: compact ? 1 : 1.35 }}>
      <Box
        aria-hidden="true"
        sx={{
          display: 'grid',
          width: compact ? 32 : 38,
          height: compact ? 32 : 38,
          flex: '0 0 auto',
          placeItems: 'center',
          borderRadius: '8px 8px 8px 3px',
          color: '#FFF8EE',
          bgcolor: '#D9481C',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)',
        }}
      >
        <GraphicEqRounded sx={{ fontSize: compact ? 23 : 27 }} />
      </Box>
      <Box sx={{ lineHeight: 1 }}>
        <Typography
          component="span"
          sx={{
            display: 'block',
            color: main,
            fontSize: compact ? '0.9rem' : '1rem',
            fontWeight: 800,
            letterSpacing: '-0.025em',
          }}
        >
          AURELIA
        </Typography>
        <Typography
          component="span"
          sx={{
            display: 'block',
            mt: 0.55,
            color: sub,
            fontSize: compact ? '0.64rem' : '0.68rem',
            fontWeight: 650,
            letterSpacing: '0.08em',
          }}
        >
          VOICE INTELLIGENCE
        </Typography>
      </Box>
    </Box>
  );
}
