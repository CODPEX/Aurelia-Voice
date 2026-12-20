import { createTheme } from '@mui/material/styles';

const ink = '#172622';
const paper = '#FCFAF5';
const canvas = '#F1EDE4';
const orange = '#C84518';
const line = '#D8D0C1';

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: orange, dark: '#9E3513', light: '#E36A3D', contrastText: '#FFF9F1' },
    secondary: { main: '#285C54', dark: '#183B36', light: '#5E8C82', contrastText: '#F5FBF8' },
    background: { default: canvas, paper },
    text: { primary: ink, secondary: '#596762' },
    success: { main: '#247354', dark: '#18553D', light: '#E3F0E9' },
    warning: { main: '#A56415', dark: '#79460B', light: '#F8ECD7' },
    error: { main: '#B43C2D', dark: '#82261C', light: '#F8E6E0' },
    divider: line,
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"Manrope Variable", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    h1: { fontWeight: 800, fontSize: '2.5rem', lineHeight: 1.14, letterSpacing: '-0.04em' },
    h2: { fontWeight: 800, fontSize: '1.75rem', lineHeight: 1.22, letterSpacing: '-0.025em' },
    h3: { fontWeight: 750, fontSize: '1.22rem', lineHeight: 1.35, letterSpacing: '-0.015em' },
    h4: { fontWeight: 700, fontSize: '1.05rem', lineHeight: 1.4 },
    h5: { fontWeight: 700, fontSize: '0.98rem', lineHeight: 1.4 },
    h6: { fontWeight: 700, fontSize: '0.9rem', lineHeight: 1.4 },
    subtitle1: { fontWeight: 700 },
    subtitle2: { fontWeight: 700, fontSize: '0.82rem' },
    body1: { fontSize: '0.925rem', lineHeight: 1.7 },
    body2: { fontSize: '0.84rem', lineHeight: 1.62 },
    button: { fontWeight: 700, textTransform: 'none', letterSpacing: '0.01em' },
    caption: { fontSize: '0.76rem', lineHeight: 1.55 },
    overline: { fontSize: '0.68rem', lineHeight: 1.4, letterSpacing: '0.13em', fontWeight: 800 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: canvas, color: ink },
        '::selection': { backgroundColor: '#F1C3AD', color: '#171E1C' },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
        rounded: { borderRadius: 10 },
        outlined: { borderColor: line },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { minHeight: 38, borderRadius: 6, paddingInline: 16, whiteSpace: 'nowrap' },
        outlined: { borderColor: '#C8BFB0', backgroundColor: 'rgba(255,252,246,0.55)' },
      },
    },
    MuiIconButton: {
      styleOverrides: { root: { borderRadius: 6 } },
    },
    MuiTextField: {
      defaultProps: { size: 'small', fullWidth: true },
    },
    MuiInputLabel: {
      styleOverrides: { root: { fontWeight: 600 } },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 6,
          backgroundColor: '#FFFDF9',
          fontSize: '0.9rem',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#C8BFB0' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#827A6A' },
          '&.Mui-focused': { boxShadow: '0 0 0 3px rgba(200,69,24,0.12)' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1.5 },
        },
      },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { marginLeft: 1, lineHeight: 1.5 } },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 5, fontWeight: 700, fontSize: '0.73rem' },
        outlined: { borderColor: '#CFC5B5' },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 6, alignItems: 'flex-start', fontSize: '0.84rem' },
        message: { paddingTop: 1 },
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { borderRadius: 5, fontSize: '0.76rem' } },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 10, border: `1px solid ${line}` } },
    },
    MuiSnackbarContent: {
      styleOverrides: { root: { borderRadius: 6, fontWeight: 600 } },
    },
  },
});
