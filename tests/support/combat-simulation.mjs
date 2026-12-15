import { Simulation as RuntimeSimulation } from '../../src/simulation.js';

// Isolated combat/routing fixtures deliberately skip the physical operation.
// Production and operation integration suites use RuntimeSimulation directly.
export class Simulation extends RuntimeSimulation{
  constructor(seed,options={}){super(seed,{operations:false,...options});}
}
