import type { ReactNode } from 'react';
import { Box, Paper, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';

interface SectionPanelProps {
  eyebrow?: string;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  sx?: SxProps<Theme>;
  className?: string;
}

export default function SectionPanel({ eyebrow, title, description, action, children, sx, className = '' }: SectionPanelProps) {
  return (
    <Paper variant="outlined" className={`section-panel ${className}`} sx={sx}>
      {title || action ? (
        <Box className="section-panel-head">
          <Box>
            {eyebrow ? <Typography className="panel-eyebrow">{eyebrow}</Typography> : null}
            {title ? (
              <Typography component="h2" className="panel-title">
                {title}
              </Typography>
            ) : null}
            {description ? <Typography className="panel-description">{description}</Typography> : null}
          </Box>
          {action ? <Box className="section-panel-action">{action}</Box> : null}
        </Box>
      ) : null}
      {children}
    </Paper>
  );
}
