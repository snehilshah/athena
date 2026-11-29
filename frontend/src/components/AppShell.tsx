import { NavLink, Outlet, useLocation } from 'react-router'
import { BookOpen, Bot, ChessKing, FlaskConical, Microscope, Moon, Palette, Sun, Swords } from 'lucide-react'
import { useState } from 'react'
import { BoardSettings } from '@/components/BoardSettings'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { briefForAI } from '@/lib/ai'
import { Toaster } from '@/components/ui/sonner'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { useTheme } from '@/lib/theme'

export interface Section {
  path: string
  title: string
  icon: typeof Microscope
  soon?: boolean
  blurb: string
}

// The app's sections. `soon` ones show a placeholder page describing what's coming.
export const SECTIONS: { label: string; items: Section[] }[] = [
  {
    label: 'Your games',
    items: [
      { path: '/review', title: 'Game review', icon: Microscope,
        blurb: 'Every move of your games judged in winning chances, with the reason behind each turning point.' },
    ],
  },
  {
    label: 'Practice',
    items: [
      { path: '/explore', title: 'Explore', icon: FlaskConical,
        blurb: 'Move pieces freely and get a live eval plus an explanation of your idea: "what if I had played this instead?"' },
      { path: '/openings', title: 'Openings', icon: BookOpen,
        blurb: 'Your repertoire as a tree, what players at your rating actually reply, and practice against human-like deviations — learning plans, not memorising lines.' },
      { path: '/endgames', title: 'Endgames', icon: ChessKing,
        blurb: 'Classic positions (Lucena, Philidor, opposition…) played against the tablebase, with drills on the one move that saves or wins.' },
      { path: '/tactics', title: 'Tactics', icon: Swords,
        blurb: 'Puzzles made from your own mistakes, mixed with Lichess puzzles from the openings you play.' },
    ],
  },
]

const ALL = SECTIONS.flatMap((g) => g.items)

function AppSidebar() {
  const { dark, toggle } = useTheme()
  const { pathname } = useLocation()
  const [boardOpen, setBoardOpen] = useState(false)
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<NavLink to="/review" />} tooltip="Athena">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                <ChessKing className="size-4" />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="font-semibold">Athena</span>
                <span className="text-xs text-muted-foreground">chess, explained</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {SECTIONS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((s) => (
                  <SidebarMenuItem key={s.path}>
                    <SidebarMenuButton render={<NavLink to={s.path} />} isActive={pathname.startsWith(s.path)} tooltip={s.title}>
                      <s.icon />
                      <span>{s.title}</span>
                    </SidebarMenuButton>
                    {s.soon && <SidebarMenuBadge className="text-[10px] text-muted-foreground">soon</SidebarMenuBadge>}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => setBoardOpen(true)} tooltip="Board">
              <Palette />
              <span>Board</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={toggle} tooltip={dark ? 'Light theme' : 'Dark theme'}>
              {dark ? <Sun /> : <Moon />}
              <span>{dark ? 'Light theme' : 'Dark theme'}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      <BoardSettings open={boardOpen} onOpenChange={setBoardOpen} />
    </Sidebar>
  )
}

/** Copies what's on screen, with the engine's facts, as a prompt for any AI chat. */
function CopyForAI() {
  const copy = () => {
    toast.promise(briefForAI().then((md) => navigator.clipboard.writeText(md)), {
      loading: 'Collecting the engine facts…',
      success: 'Copied. Paste it into any AI chat (Claude, ChatGPT, Gemini…).',
      error: (e: Error) => `Couldn't copy: ${e.message}`,
    })
  }
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={copy} />}>
        <Bot /> Copy for AI
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        Copies this position, the moves, Stockfish's lines and Athena's verdict as a prompt for any AI chat.
        For Claude Code / Codex / Gemini CLI, connect Athena's MCP server instead: run <code>./athena ai-setup</code>.
      </TooltipContent>
    </Tooltip>
  )
}

/** Sidebar navigation + a slim top bar + the current page. */
export function AppShell() {
  const { pathname } = useLocation()
  const { dark } = useTheme()
  const section = ALL.find((s) => pathname.startsWith(s.path))
  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar />
      <SidebarInset className="min-w-0 overflow-hidden">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger className="text-muted-foreground" />
          <span className="text-sm font-medium">{section?.title ?? 'Athena'}</span>
          <CopyForAI />
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          <Outlet />
        </div>
      </SidebarInset>
      <Toaster position="bottom-right" theme={dark ? 'dark' : 'light'} />
    </SidebarProvider>
  )
}
