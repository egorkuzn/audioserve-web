export enum EventType {
  FileCached,
  FileDeleted,
}

export interface CacheEvent {
  kind: EventType;
  item: CachedItem;
}

export interface CachedItem {
  cachedUrl: string;
  originalUrl: string;
}

export interface PrefetchDetail {
  url: string;
  folderPosition?: number;
  cancelRunning?: boolean;
  lowPriority?: boolean;
}

export interface PrefetchPlaybackPosition {
  url: string;
  folderPosition: number;
}

export type PrefetchRequest = PrefetchDetail | string;

export type CacheEventHandler = (evt: CacheEvent) => void;

export interface Cache {
  ensureStarted();
  getCachedUrl(url: string): Promise<CachedItem | null>;
  getCachedPaths(collection: number, folder: string): Promise<string[]>;
  cacheAhead(
    urls: PrefetchRequest[],
    currentlyPlaying?: PrefetchPlaybackPosition
  ): void;
  cancelPendingLoads(
    pathPrefix: string,
    includingRunning?: boolean,
    keepDirect?: boolean
  ): void;
  addListener(l: CacheEventHandler): void;
  removeListener(l: CacheEventHandler): void;
  clearCache(): Promise<void>;
  /** Удаляет из офлайн-кэша файлы по путям коллекции (файл или папка целиком). */
  removeCachedPaths(collection: number, paths: string[]): Promise<number>;
  onQueueSizeChanged(callback: (n: number) => void): void;
  maxParallelLoads: number;
}
