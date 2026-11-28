import type { Section } from '@/components/AppShell'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Placeholder for a section that isn't built yet: says what it will do. */
export function ComingSoon({ section }: { section: Section }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <Card className="max-w-lg">
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-primary">
            <section.icon className="size-5" />
          </div>
          <CardTitle>{section.title}</CardTitle>
          <CardDescription>Not built yet</CardDescription>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed">{section.blurb}</CardContent>
      </Card>
    </div>
  )
}
