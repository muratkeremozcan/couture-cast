import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dexOwners,
  revenueCatRuleFacts,
  revenueCatUsageFacts,
} from './android-test-store-provenance.mjs'

const ENUM = 'com.revenuecat.purchases.APIKeyValidator$APIKeyPlatform'
const PARCELABLE = 'com.revenuecat.purchases.CustomerInfo'

test('projects only RevenueCat keep declarations and recognized member rules', () => {
  const config = `
-keepclassmembers enum com.revenuecat.** {
  <fields>;
  public static **[] values();
  public static ** valueOf(java.lang.String);
  void unrelated();
}
-keepclassmembers class com.revenuecat.** implements android.os.Parcelable { public static final ** CREATOR; }
-keep class com.private.** { *; }
`
  assert.deepEqual(revenueCatRuleFacts(config), [
    {
      owner: '-keepclassmembers enum com.revenuecat.**',
      members: [
        '<fields>;',
        'public static **[] values();',
        'public static ** valueOf(java.lang.String);',
      ],
    },
    {
      owner: '-keepclassmembers class com.revenuecat.** implements android.os.Parcelable',
      members: ['public static final ** CREATOR;'],
    },
  ])
})

test('projects member removals only for named proof owners', () => {
  const usage = `${ENUM}:
    public static kotlin.enums.EnumEntries getEntries()
    public static com.revenuecat.purchases.APIKeyValidator$APIKeyPlatform GOOGLE
${PARCELABLE}:
    public static android.os.Parcelable$Creator CREATOR
com.private.Class:
    public void values()
`
  assert.deepEqual(revenueCatUsageFacts(usage), [
    { owner: ENUM, member: 'getEntries' },
    { owner: ENUM, member: 'GOOGLE' },
    { owner: PARCELABLE, member: 'CREATOR' },
  ])
})

test('retains actual DEX definitions for selected owners and omits references and other names', () => {
  const dump = `Class #0            -
  Class descriptor  : 'Lother/Class;'
      type          : 'Lcom/revenuecat/purchases/CustomerInfo;'
      name          : 'CREATOR'
Class #1            -
  Class descriptor  : 'Lcom/revenuecat/purchases/CustomerInfo;'
      name          : 'CREATOR'
      name          : 'unrelated'
Class #2            -
  Class descriptor  : 'La;'
      name          : 'values'
      name          : 'TEST'
`
  assert.deepEqual(dexOwners(dump, new Set([ENUM, PARCELABLE, 'a'])), [
    { name: PARCELABLE, members: ['CREATOR'] },
    { name: 'a', members: ['TEST', 'values'] },
  ])
})
