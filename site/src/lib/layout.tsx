import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'
import { MobileHeader } from '@/components/mobile-header'
import { appName, gitConfig } from './shared'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: appName, url: '/', component: <MobileHeader /> },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  }
}
