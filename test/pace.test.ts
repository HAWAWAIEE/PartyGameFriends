// 신나서 버튼을 마구 눌러도 방에서 쫓겨나지 않는다
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { policy } from '../src/core/policy/index.ts';

test('화면이 지키는 빠르기는 방의 한계를 넘지 않는다', () => {
  const { burst, perSec, messages, messagesMs } = policy.door; assert.ok(burst + perSec * messagesMs / 1000 <= messages);
});
