import assert from 'node:assert/strict';
import { getPendingUpgradeOffers } from '../../src/upgrades.js';

// Lifecycle tests exercise their original boundaries after performing the new
// required equipment choice through the same authoritative command as the UI.
export function claimPendingUpgrades(sim){
  for(const offer of getPendingUpgradeOffers(sim.run)){
    const result=sim.runCommand(offer.seat??0,{
      action:'equip',offerId:offer.id,upgradeId:offer.choices[0],
      version:sim.roomVersion,choiceVersion:sim.run.choiceVersion
    });
    assert.equal(result.ok,true,result.message);
  }
}
