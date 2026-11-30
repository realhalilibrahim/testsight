import { expect, test } from 'vitest'

function connectFixture() {
  throw new Error('Fixture database unavailable')
}

test.each(Array.from({ length: 30 }, (_, i) => i + 1))('checkout %i', () => connectFixture())
test('healthy check', () => expect(2 + 2).toBe(4))
test.skip('planned check', () => {})
