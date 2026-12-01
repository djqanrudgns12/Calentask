import localFont from 'next/font/local'

export const fontDisplay = localFont({
  src: [
    { path: '../app/fonts/Paperlogy-5Medium.woff2', weight: '500', style: 'normal' },
    { path: '../app/fonts/Paperlogy-6SemiBold.woff2', weight: '600', style: 'normal' },
    { path: '../app/fonts/Paperlogy-7Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-ct-display',
  display: 'swap',
})

export const fontSans = localFont({
  src: [
    { path: '../app/fonts/Freesentation-4Regular.woff2', weight: '400', style: 'normal' },
    { path: '../app/fonts/Freesentation-5Medium.woff2', weight: '500', style: 'normal' },
    { path: '../app/fonts/Freesentation-6SemiBold.woff2', weight: '600', style: 'normal' },
    { path: '../app/fonts/Freesentation-7Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-ct-sans',
  display: 'swap',
})

export const fontEditorial = localFont({
  src: [
    { path: '../app/fonts/Eulyoo1945-Regular.woff2', weight: '400', style: 'normal' },
    { path: '../app/fonts/Eulyoo1945-SemiBold.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--font-ct-editorial',
  display: 'swap',
})

export const fontRidi = localFont({
  src: [
    { path: '../app/fonts/RIDIBatang.woff2', weight: '400', style: 'normal' },
  ],
  variable: '--font-ct-ridi',
  display: 'swap',
})

export const ctFontVariables = [
  fontDisplay.variable,
  fontSans.variable,
  fontEditorial.variable,
  fontRidi.variable,
].join(' ')
