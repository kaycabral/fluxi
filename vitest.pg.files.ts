import { afterAll } from 'vitest'
import { closeOwner } from './src/db/test-database'

// Every file's fixtures share one owner connection (`owner()`); close it per file.
afterAll(async () => {
  await closeOwner()
})
