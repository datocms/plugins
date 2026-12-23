import type { RenderItemFormSidebarCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import CommentsBar from '@/entrypoints/CommentsBar';
import { SidebarNavigationProvider } from '@/entrypoints/contexts/NavigationCallbacksContext';
import { TEXTS } from '@/texts';

/** What the frame of the comments sidebar draws (see utils/mount.ts) */
export default function CommentsSidebarFrame({
  ctx,
}: {
  ctx: RenderItemFormSidebarCtx;
}) {
  return (
    <Canvas ctx={ctx} texts={TEXTS}>
      <SidebarNavigationProvider ctx={ctx}>
        <CommentsBar ctx={ctx} />
      </SidebarNavigationProvider>
    </Canvas>
  );
}
