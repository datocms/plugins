import type { RenderPageCtx } from 'datocms-plugin-sdk';
import { contextKey } from '../utils/contextKey';
import ProjectPage from './ProjectPage';

/** The page as the hook renders it: a new project or environment starts afresh. */
export default function ProjectPageEntry({ ctx }: { ctx: RenderPageCtx }) {
  return <ProjectPage key={contextKey(ctx)} ctx={ctx} />;
}
