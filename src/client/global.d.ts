// 浏览器端运行环境的最小类型声明：DSH 的模块加载器契约。
// 只声明本项目用到的部分，避免依赖 DSH 内部类型包。

export {};

declare global {
  interface Window {
    __ModuleLoader__: {
      load(module: {
        id: string;
        factory(require: (specifier: string) => unknown): unknown;
      }): void;
    };
  }
}
