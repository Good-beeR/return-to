// Finite encounter scripts refer to authored sectors, never route indices.
export const ENCOUNTERS=[
  {
    "id": "crash_intro",
    "levelId": "crash_site",
    "tutorial": true,
    "wavePause": 1.1,
    "objective": {
      "kind": "lesson",
      "title": "Пробуждение сборщика",
      "actionName": "Запустить сборщик",
      "hint": "Освойте перехват и ответ. Затем оба вернитесь к своим посадочным меткам.",
      "duration": 0,
      "maxAlive": 2,
      "triggers": [],
      "rangedClearance": 1.6,
      "task": "lesson"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "north",
          "point": 0
        }
      ],
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        },
        {
          "type": "shooter",
          "delay": 10,
          "followPrevious": true,
          "sector": "east",
          "point": 0
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "battery_split",
    "levelId": "battery_yard",
    "tutorial": false,
    "wavePause": 2.2,
    "objective": {
      "kind": "extract",
      "title": "Извлечение силового модуля",
      "actionName": "Начать извлечение",
      "hint": "Крепления по сторонам разделителя. Снимите оба возвращёнными снарядами, пока сборщик извлекает модуль.",
      "duration": 50,
      "maxAlive": 3,
      "triggers": [
        0,
        0.3,
        0.62
      ],
      "rangedClearance": 2.5,
      "task": "clamps"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        }
      ],
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 1
        },
        {
          "type": "shooter",
          "delay": 1.8,
          "sector": "east",
          "point": 0
        }
      ],
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 2
        },
        {
          "type": "shield",
          "delay": 1.8,
          "sector": "east",
          "point": 1
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "foundry_front",
    "levelId": "cold_foundry",
    "tutorial": false,
    "wavePause": 1.6,
    "objective": {
      "kind": "extract",
      "title": "Извлечение силового модуля",
      "actionName": "Начать извлечение",
      "hint": "Крепления на двух флангах открытой площадки. Снимите оба возвращёнными снарядами, пока сборщик извлекает модуль.",
      "duration": 50,
      "maxAlive": 3,
      "triggers": [
        0,
        0.3,
        0.62
      ],
      "rangedClearance": 2.5,
      "task": "clamps"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        }
      ],
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 1
        },
        {
          "type": "shooter",
          "delay": 1.8,
          "sector": "east",
          "point": 0
        }
      ],
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 2
        },
        {
          "type": "shield",
          "delay": 1.8,
          "sector": "east",
          "point": 1
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "service_repair",
    "levelId": "salvage_court",
    "tutorial": false,
    "wavePause": 1.6,
    "objective": {
      "kind": "extract",
      "title": "Подключение ремонтного стенда",
      "actionName": "Подключить стенд",
      "hint": "Стенд работает сам. Прикрывайте сборщик и напарника.",
      "duration": 42,
      "maxAlive": 3,
      "triggers": [
        0,
        0.48
      ],
      "rangedClearance": 2.5,
      "task": "timed"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        },
        {
          "type": "shooter",
          "delay": 1.6,
          "sector": "east",
          "point": 0
        }
      ],
      [
        {
          "type": "shield",
          "delay": 0,
          "sector": "west",
          "point": 1
        },
        {
          "type": "shooter",
          "delay": 1.5,
          "sector": "east",
          "point": 1
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "scrap_raid",
    "levelId": "salvage_court",
    "tutorial": false,
    "wavePause": 1.6,
    "objective": {
      "kind": "extract",
      "title": "Погрузка запаса лома",
      "actionName": "Начать погрузку",
      "hint": "Удерживайте два обхода между островками металла.",
      "duration": 48,
      "maxAlive": 4,
      "triggers": [
        0,
        0.46
      ],
      "rangedClearance": 2.5,
      "task": "timed"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        },
        {
          "type": "bomber",
          "delay": 1.6,
          "sector": "east",
          "point": 0
        }
      ],
      [
        {
          "type": "rammer",
          "delay": 0,
          "sector": "north",
          "point": 0
        },
        {
          "type": "shield",
          "delay": 1.4,
          "sector": "west",
          "point": 2
        },
        {
          "type": "shooter",
          "delay": 2.6,
          "sector": "east",
          "point": 2
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "navigation_recovery",
    "levelId": "navigation_wreck",
    "tutorial": false,
    "wavePause": 2.2,
    "objective": {
      "kind": "extract",
      "title": "Извлечение навигационного блока",
      "actionName": "Начать извлечение",
      "hint": "Крепления во внешних проходах обломков. Снимите оба возвращёнными снарядами, пока сборщик извлекает модуль.",
      "duration": 55,
      "maxAlive": 4,
      "triggers": [
        0,
        0.48
      ],
      "rangedClearance": 2.5,
      "task": "clamps"
    },
    "waves": [
      [
        {
          "type": "bomber",
          "delay": 0,
          "sector": "west",
          "point": 0
        },
        {
          "type": "bomber",
          "delay": 1.1,
          "sector": "east",
          "point": 0
        },
        {
          "type": "shooter",
          "delay": 2,
          "sector": "north",
          "point": 0
        }
      ],
      [
        {
          "type": "rammer",
          "delay": 0,
          "sector": "west",
          "point": 1
        },
        {
          "type": "shooter",
          "delay": 1.2,
          "sector": "east",
          "point": 1
        },
        {
          "type": "shield",
          "delay": 2,
          "sector": "north",
          "point": 1
        },
        {
          "type": "bomber",
          "delay": 3,
          "sector": "north",
          "point": 0
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  },
  {
    "id": "launch_install",
    "levelId": "launch_pad",
    "tutorial": false,
    "wavePause": 1.7,
    "objective": {
      "kind": "install",
      "title": "Установка модулей",
      "actionName": "Начать установку",
      "hint": "Сборщик устанавливает найденные детали. Затем оба вернитесь на борт.",
      "duration": 60,
      "maxAlive": 4,
      "triggers": [
        0,
        0.3,
        0.62
      ],
      "rangedClearance": 2.5,
      "task": "timed"
    },
    "waves": [
      [
        {
          "type": "shooter",
          "delay": 0,
          "sector": "west",
          "point": 0
        },
        {
          "type": "shield",
          "delay": 1.4,
          "sector": "east",
          "point": 0
        }
      ],
      [
        {
          "type": "bomber",
          "delay": 0,
          "sector": "north",
          "point": 0
        },
        {
          "type": "shooter",
          "delay": 1.5,
          "sector": "east",
          "point": 1
        }
      ],
      [
        {
          "type": "rammer",
          "delay": 0,
          "sector": "west",
          "point": 1
        },
        {
          "type": "bomber",
          "delay": 1.3,
          "sector": "east",
          "point": 2
        },
        {
          "type": "shield",
          "delay": 2.4,
          "sector": "north",
          "point": 1
        },
        {
          "type": "shooter",
          "delay": 3.8,
          "sector": "east",
          "point": 3
        }
      ]
    ],
    "pressure": {
      "maxWindups": 2,
      "maxDangerous": 2
    }
  }
];
export function getEncounterDef(id){return ENCOUNTERS.find(encounter=>encounter.id===id)??null;}
export function getEncounterForLevel(levelId){return ENCOUNTERS.find(encounter=>encounter.levelId===levelId)??null;}
export function resolveEncounter(encounter,level,node=null){
  if(!encounter||!level)return null;
  return {...level,...encounter,name:node?.name??level.name,sub:node?.description??level.sub,
    waves:encounter.waves.map((wave,squad)=>wave.map(s=>{
      const p=level.operation.spawnSectors[s.sector]?.[s.point??0];
      if(!p)throw new RangeError('Unknown spawn anchor: '+encounter.id+'/'+s.sector+'/'+s.point);
      return {...s,x:p.x,z:p.z,squadId:encounter.id+':'+squad};
    }))};
}
