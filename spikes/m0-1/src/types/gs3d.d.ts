declare module "@mkkellogg/gaussian-splats-3d" {
  import { Group } from "three";

  export const SceneRevealMode: {
    Default: unknown;
    Gradual: unknown;
    Instant: unknown;
  };

  export const RenderMode: {
    Always: unknown;
    OnChange: unknown;
  };

  export class DropInViewer extends Group {
    viewer: {
      splatMesh?: {
        getSplatCount?(): number;
      };
    };
    constructor(options?: Record<string, unknown>);
    addSplatScene(path: string, options?: Record<string, unknown>): Promise<void>;
    getSceneCount(): number;
    dispose(): Promise<void>;
  }
}
