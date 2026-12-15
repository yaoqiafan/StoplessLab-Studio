// 让 node:test 直接加载 src/ 里的 TypeScript 模块（不引入任何新依赖）：
// Node 22.18+ 自带类型剥离；这里只补上 Vite 风格的无扩展名相对导入解析。
import { register } from 'node:module';

register('./ts-resolve-hooks.mjs', import.meta.url);
