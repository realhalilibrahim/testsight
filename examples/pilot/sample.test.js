import { expect, test } from 'vitest'

function connectFixture() {
  expect(503, 'Fixture database unavailable').toBe(200)
}

test.each(Array.from({ length: 30 }, (_, i) => i + 1))('checkout %i', () => connectFixture())
test('healthy check', () => expect(2 + 2).toBe(4))
test.skip('planned check', () => {})
