import {
  ArgumentInvalidException,
  ArgumentOutOfRangeException,
} from '@oppenheimer/backend-ddd/domain';
import { throwTimeErrorsAs } from '@oppenheimer/shared/time';

// The exceptions filter and the bots' toolbox recognise a refused argument by these classes.
throwTimeErrorsAs({
  invalid: (message) => new ArgumentInvalidException(message),
  outOfRange: (message) => new ArgumentOutOfRangeException(message),
});
