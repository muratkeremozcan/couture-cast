// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { workDatabaseReflection } from './sdk58-r8-reflection.mjs'

const DATABASE = 'androidx.work.impl.WorkDatabase_Impl'
const dump = `Class #0            -
  Class descriptor  : 'Landroidx/work/impl/WorkDatabase_Impl;'
  Direct methods    -
    #0              : (in Landroidx/work/impl/WorkDatabase_Impl;)
      name          : '<init>'
      type          : '()V'
Class #1            -
  Class descriptor  : 'Landroidx/work/impl/Other;'
  Direct methods    -
    #0              : (in Landroidx/work/impl/Other;)
      name          : '<init>'
      type          : '()V'`

test('the generated database constructor survives in the packaged DEX', () => {
  assert.deepEqual(workDatabaseReflection([dump]), {
    class: DATABASE,
    defaultConstructor: true,
  })
  assert.throws(
    () => workDatabaseReflection([dump.replace('WorkDatabase_Impl', 'Renamed')]),
    /sdk58_r8_work_database_not_unique/
  )
  assert.throws(
    () => workDatabaseReflection([dump.replace('()V', '(I)V')]),
    /sdk58_r8_work_database_default_constructor_missing/
  )
  assert.throws(
    () => workDatabaseReflection([dump, dump]),
    /sdk58_r8_work_database_not_unique/
  )
})
