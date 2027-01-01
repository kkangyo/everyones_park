// scripts/add-pet-houses.ts 가 assets/models/pet-house-winter-catalog.json 에서 뽑아 만든 파일 (손으로 고치지 말 것). 길이는 이미 scale 을 곱한 값
import type { PetHouseModel } from "./petHouses";

export const PET_HOUSE_MODELS: Readonly<Record<string, PetHouseModel>> = {
  "01-woodland-cabin": {
    "label": "숲속 오두막",
    "asset": "/models/pet-house-winter-woodland-cabin.glb",
    "scale": 0.8,
    "min": [
      -1.04,
      0.0009,
      -1.0953
    ],
    "max": [
      1.04,
      2.3982,
      1.0953
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat",
          "small-dog",
          "dog"
        ],
        "floorY": 0.4158,
        "path": [
          [
            0,
            0,
            1.6154
          ],
          [
            0,
            0.4222,
            1.1354
          ],
          [
            0,
            0.4222,
            0.608
          ],
          [
            0,
            0.4254,
            0.24
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              -0.061,
              0.4255,
              -0.0822
            ],
            "yaw": 1.5708
          },
          "small-dog": {
            "at": [
              -0.0442,
              0.426,
              0.0514
            ],
            "yaw": 1.5708
          },
          "dog": {
            "at": [
              -0.0425,
              0.4534,
              0.019
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  },
  "02-mushroom-house": {
    "label": "버섯 하우스",
    "asset": "/models/pet-house-winter-mushroom-house.glb",
    "scale": 0.96,
    "min": [
      -1.488,
      0,
      -1.4929
    ],
    "max": [
      1.488,
      2.8166,
      1.4929
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat",
          "small-dog"
        ],
        "floorY": 0.4752,
        "path": [
          [
            0.192,
            0,
            2.1169
          ],
          [
            0.192,
            0.4829,
            1.5409
          ],
          [
            0.192,
            0.4829,
            1.0752
          ],
          [
            0.192,
            0.4867,
            0.8832
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              0.131,
              0.4867,
              0.513
            ],
            "yaw": 1.5708
          },
          "small-dog": {
            "at": [
              0.1478,
              0.4834,
              0.7042
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  },
  "03-pebble-house": {
    "label": "조약돌 하우스",
    "asset": "/models/pet-house-winter-pebble-house.glb",
    "scale": 0.92,
    "min": [
      -1.288,
      0.0002,
      -0.9645
    ],
    "max": [
      1.288,
      2.3343,
      0.9645
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat"
        ],
        "floorY": 0.7571,
        "path": [
          [
            0,
            0,
            1.5624
          ],
          [
            0,
            0.7644,
            1.0104
          ],
          [
            0,
            0.7644,
            0.7176
          ],
          [
            0,
            0.7681,
            0.4968
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              -0.061,
              0.7681,
              0.1386
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  },
  "04-camper-house": {
    "label": "미니 캠핑카",
    "asset": "/models/pet-house-winter-camper-house.glb",
    "scale": 0.74,
    "min": [
      -1.0726,
      0.0001,
      -1.0301
    ],
    "max": [
      1.073,
      2.007,
      1.0297
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat",
          "small-dog",
          "dog"
        ],
        "floorY": 0.4736,
        "path": [
          [
            0.222,
            0,
            1.5107
          ],
          [
            0.222,
            0.4795,
            1.0667
          ],
          [
            0.222,
            0.4795,
            0.4736
          ],
          [
            0.222,
            0.4825,
            0.222
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              0.161,
              0.4825,
              -0.0822
            ],
            "yaw": 1.5708
          },
          "small-dog": {
            "at": [
              0.1778,
              0.483,
              0.0514
            ],
            "yaw": 1.5708
          },
          "dog": {
            "at": [
              0.1795,
              0.5104,
              0.019
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  },
  "05-log-house": {
    "label": "통나무 아지트",
    "asset": "/models/pet-house-winter-log-house.glb",
    "scale": 0.8,
    "min": [
      -1.36,
      0.0006,
      -1.1844
    ],
    "max": [
      1.36,
      2.2576,
      1.1844
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat"
        ],
        "floorY": 0.5568,
        "path": [
          [
            -0.424,
            0,
            1.7044
          ],
          [
            -0.424,
            0.5632,
            1.2244
          ],
          [
            -0.424,
            0.5632,
            0.704
          ],
          [
            -0.424,
            0.5664,
            0.4
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              -0.485,
              0.5664,
              0.0778
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  },
  "06-leaf-house": {
    "label": "나뭇잎 하우스",
    "asset": "/models/pet-house-winter-leaf-house.glb",
    "scale": 0.9,
    "min": [
      -1.26,
      0.0001,
      -1.1811
    ],
    "max": [
      1.26,
      2.0873,
      1.1811
    ],
    "rooms": [
      {
        "id": "main",
        "sizes": [
          "cat",
          "dog"
        ],
        "floorY": 0.3462,
        "path": [
          [
            0.108,
            0,
            1.7661
          ],
          [
            0.108,
            0.3534,
            1.2261
          ],
          [
            0.108,
            0.3534,
            0.522
          ],
          [
            0.108,
            0.357,
            0.27
          ]
        ],
        "sleep": {
          "cat": {
            "at": [
              0.047,
              0.3571,
              -0.0822
            ],
            "yaw": 1.5708
          },
          "dog": {
            "at": [
              0.0655,
              0.385,
              0.019
            ],
            "yaw": 1.5708
          }
        }
      }
    ]
  }
};
