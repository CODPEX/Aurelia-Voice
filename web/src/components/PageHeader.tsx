import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

interface PageHeaderProps {
  index: string;
  section: string;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
}

export default function PageHeader({ index, section, title, description, actions }: PageHeaderProps) {
  return (
    <Box
      component="header"
      sx={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 2.5,
        mb: 3.5,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component="div"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.2,
            mb: 1.3,
            color: '#756E61',
            fontSize: '0.67rem',
            fontWeight: 800,
            letterSpacing: '0.14em',
          }}
        >
          <span style={{ color: '#C84518' }}>{index}</span>
          <span aria-hidden="true">/</span>
          <span>{section}</span>
        </Typography>
        <Typography
          component="h1"
          className="display-title"
          sx={{ fontSize: { xs: '1.95rem', sm: '2.4rem', md: '2.65rem' }, color: '#172622' }}
        >
          {title}
        </Typography>
        <Typography sx={{ maxWidth: 720, mt: 1.05, color: '#5C6862', fontSize: '0.9rem', lineHeight: 1.75 }}>
          {description}
        </Typography>
      </Box>
      {actions ? <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>{actions}</Box> : null}
    </Box>
  );
}
